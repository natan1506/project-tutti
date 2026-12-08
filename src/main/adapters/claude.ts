import { query, type CanUseTool, type Options, type SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { homedir } from 'node:os'
import type { AgentEvent } from '@shared/events'
import type { LimitWindow, WindowKind } from '@shared/usage'
import { classifyToolCall, decide, isReadOnlyCommand, summarizeToolCall } from '../policy/commandPolicy'
import { join } from 'node:path'
import { AGENT_CALL_TOOL, DELEGATE_TOOL, makeTuttiServer } from '../team/agentCalls'
import { leadInstructions } from '../team/prompts'
import { BROWSER_TOOL_PREFIX, browserToolEvent } from '../browser/browserPolicy'
import { BROWSER_HINT, makeBrowserServer } from '../browser/browserTools'
import { safeEnv } from './env'
import { systemAppend, type AdapterRunOptions, type AgentAdapter } from './types'
import { mcpToolAccess } from '../mcp/forAgent'
import { executableFor } from './executables'

const FILE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
/** Partes do .git que mudam o que o git executa (hooks, filtros, outro repositório comum). */
const GIT_PROTECTED = ['.git/hooks', '.git/config', '.git/config.worktree', '.git/commondir', '.git/info']
/** Credenciais na home que nenhum comando do Sozinho precisa ler. */
const HOME_SECRETS = ['.ssh', '.aws', '.gnupg', '.config/gh', '.netrc', 'Library/Keychains', '.docker', '.kube']
const CONSULT_BLOCKED = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Bash', 'WebFetch', 'WebSearch', 'Task']
const CONSULT_ALLOWED = new Set(['Read', 'Glob', 'Grep', 'LS', 'NotebookRead', 'TodoWrite'])
// Além das chaves de API (env.ts), tira as variáveis herdadas de uma sessão do Claude Code que esteja rodando o app.
const dropEnv = (k: string) => k === 'CLAUDECODE' || k.startsWith('CLAUDE_CODE_')

export function buildClaudeOptions(opts: AdapterRunOptions, canUseTool: CanUseTool): Options {
  return {
    cwd: opts.cwd,
    model: opts.model ?? opts.agent.defaultModel,
    resume: opts.resumeSessionId,
    env: safeEnv(dropEnv),
    settingSources: [], strictMcpConfig: true,
    ...(executableFor('claude') ? { pathToClaudeCodeExecutable: executableFor('claude') } : {}),
    plugins: opts.skillPlugin ? [{ type: 'local', path: opts.skillPlugin.path }] : [], skills: opts.skillPlugin?.names ?? [],
    mcpServers: {
      ...((opts.askAgent || (opts.mode === 'lead' && opts.delegate)) && opts.mode !== 'consult' ? { tutti: makeTuttiServer({
        ...(opts.askAgent ? { askAgent: opts.askAgent, ...(opts.consultable ? { consultable: opts.consultable } : {}) } : {}),
        ...(opts.mode === 'lead' && opts.delegate ? { delegate: opts.delegate } : {}),
      }) } : {}),
      ...(opts.mode !== 'consult' ? Object.fromEntries((opts.mcp ?? []).map(m => [m.nome, m.launch.kind === 'http'
        ? { type: 'http' as const, url: m.launch.url }
        : { type: 'stdio' as const, command: m.launch.command, args: m.launch.args, env: m.launch.env }])) : {}),
      ...(opts.browser && opts.mode !== 'consult' ? { navegador: makeBrowserServer(opts.browser, opts.agent.id, {
        autonomy: () => opts.autonomy?.() ?? 'accept_edits', requestApproval: opts.requestApproval, signal: opts.signal,
      }, opts.askUser) } : {}),
    },
    permissionMode: 'default',
    systemPrompt: { type: 'preset', preset: 'claude_code', append: [systemAppend(opts.agent, opts.instructions), opts.mode === 'lead' ? leadInstructions(opts.agent.nome) : '', opts.browser && opts.mode !== 'consult' && opts.mode !== 'lead' ? BROWSER_HINT : ''].filter(Boolean).join('\n\n') },
    canUseTool,
    // Sozinho: escrita só no projeto, fora de .git/hooks e .git/config; falha alto se o sandbox não subir (spike-sandbox).
    // O modelo não pode pedir para sair do sandbox (allowUnsandboxedCommands); segredos da home ficam ilegíveis.
    ...(opts.sandbox && opts.mode !== 'lead' ? { sandbox: {
      enabled: true, autoAllowBashIfSandboxed: false, failIfUnavailable: true, allowUnsandboxedCommands: false,
      filesystem: {
        allowWrite: [opts.cwd],
        denyWrite: GIT_PROTECTED.map(p => join(opts.cwd, p)),
        denyRead: HOME_SECRETS.map(p => join(homedir(), p)),
      },
    } } : {}),
    ...(opts.mode === 'consult' ? { disallowedTools: CONSULT_BLOCKED } : {}),
  }
}

const WINDOW: Record<string, WindowKind> = { five_hour: 'five_hour', seven_day: 'seven_day', seven_day_opus: 'seven_day_model', seven_day_sonnet: 'seven_day_model' }

/** `rate_limit_event`: uma entrada por janela (unifiedWindows), utilização 0–1 → 0–100, reset em segundos → ms. */
export function limitsFromRateEvent(info: Record<string, unknown>, at: number): LimitWindow[] {
  const one = (name: string, w: { utilization?: number; resetsAt?: number }): LimitWindow[] =>
    WINDOW[name] && typeof w.utilization === 'number'
      ? [{ tool: 'claude', window: WINDOW[name], utilization: Math.round(w.utilization * 100), ...(w.resetsAt ? { resetsAt: w.resetsAt * 1000 } : {}), at }]
      : []
  const unified = info.unifiedWindows as Record<string, { utilization?: number; resetsAt?: number }> | undefined
  if (unified) return Object.entries(unified).flatMap(([k, w]) => one(k, w))
  return one(String(info.rateLimitType), info as { utilization?: number; resetsAt?: number })
}

export function mapClaudeMessage(msg: SDKMessage, cwd: string): AgentEvent[] {
  if (msg.type === 'rate_limit_event') {
    return limitsFromRateEvent(msg.rate_limit_info as unknown as Record<string, unknown>, Date.now()).map(limit => ({ type: 'limit' as const, limit }))
  }
  if (msg.type === 'assistant') {
    const out: AgentEvent[] = []
    for (const block of msg.message.content) {
      if (block.type === 'text') out.push({ type: 'text', text: block.text })
      else if (block.type === 'tool_use') {
        const call = { toolName: block.name, input: block.input as Record<string, unknown> }
        const browser = browserToolEvent(call.toolName, call.input)
        if (browser) { out.push({ type: 'tool', ...browser }); continue }
        const summary = summarizeToolCall(call, cwd)
        out.push({ type: 'tool', name: block.name, summary })
        if (FILE_TOOLS.has(block.name)) out.push({ type: 'file_changed', path: summary })
      }
    }
    return out
  }
  if (msg.type === 'result') {
    const u = (msg as unknown as { usage?: Record<string, number> & { output_tokens_details?: { thinking_tokens?: number } } }).usage
    const usage: AgentEvent[] = u && typeof u.input_tokens === 'number'
      ? [{ type: 'usage', tool: 'claude', tokens: {
        input: u.input_tokens + (u.cache_creation_input_tokens ?? 0), output: u.output_tokens ?? 0,
        cacheRead: u.cache_read_input_tokens ?? 0, reasoning: u.output_tokens_details?.thinking_tokens ?? 0,
      } }]
      : []
    if (!msg.is_error && msg.subtype === 'success') return [...usage, { type: 'done', sessionId: msg.session_id }]
    const errors = 'errors' in msg && Array.isArray(msg.errors) ? msg.errors.join('\n') : ''
    return [{ type: 'error', message: errors || ('result' in msg && typeof msg.result === 'string' ? msg.result : msg.subtype) }]
  }
  return []
}

interface AskInput { questions?: { question: string; options?: { label: string }[] }[] }
const NO_ANSWER = 'O Natan não respondeu; siga com a opção mais sensata e registre a suposição.'
const LEAD_DENY = 'O líder só lê. Para mudar arquivo, rodar comando ou testar, use passar_ao_time.'
const LEAD_READ = new Set(['Read', 'Glob', 'Grep', 'LS', 'NotebookRead', 'TodoWrite'])

async function askUserTool(opts: AdapterRunOptions, input: Record<string, unknown>) {
  const answers: Record<string, string> = {}
  for (const q of (input as AskInput).questions ?? []) {
    const answer = await opts.askUser?.({ text: q.question, options: q.options?.map(o => o.label) })
    if (answer == null) return { behavior: 'deny' as const, message: NO_ANSWER }
    answers[q.question] = answer
  }
  return { behavior: 'allow' as const, updatedInput: { ...input, answers } }
}

/** Escrita em MCP: o cartão mostra o que vai ser escrito, não só o nome da ferramenta. */
async function approveMcpWrite(opts: AdapterRunOptions, toolName: string, input: Record<string, unknown>) {
  const [, server, tool] = toolName.match(/^mcp__(.+?)__(.+)$/)!
  const args = JSON.stringify(input ?? {})
  const ok = await opts.requestApproval({ toolName, summary: `${server}: ${tool} ${args.length > 400 ? `${args.slice(0, 399)}…` : args}`, reason: 'mcp' })
  return ok ? { behavior: 'allow' as const, updatedInput: input } : { behavior: 'deny' as const, message: 'Natan negou esta ação do MCP.' }
}

/** Líder (desenho terminal-conversa §3.1): lê, passa ao time, pergunta; escrever em MCP sempre com o OK do Natan. */
async function leadDecision(opts: AdapterRunOptions, toolName: string, input: Record<string, unknown>) {
  const allow = { behavior: 'allow' as const, updatedInput: input }
  if (toolName === DELEGATE_TOOL || toolName === 'ToolSearch' || (opts.askAgent && toolName === AGENT_CALL_TOOL)) return allow
  const mcp = mcpToolAccess(opts.mcp ?? [], toolName)
  if (mcp === 'read') return allow
  if (mcp === 'write') return approveMcpWrite(opts, toolName, input)
  // O time também não escreve em MCP: a recusa não pode mandar passar ao time.
  if (mcp === 'deny') return { behavior: 'deny' as const, message: 'Esta ação do MCP não está liberada: ele está só leitura para você. Diga ao Natan o que faria.' }
  if (toolName === 'AskUserQuestion') return askUserTool(opts, input)
  if (LEAD_READ.has(toolName) && classifyToolCall({ toolName, input }, opts.cwd) === 'allow') return allow
  if (toolName === 'Bash' && typeof input.command === 'string' && isReadOnlyCommand(input.command, opts.cwd)) return allow
  return { behavior: 'deny' as const, message: LEAD_DENY }
}

export function makeCanUseTool(opts: AdapterRunOptions): CanUseTool {
  return async (toolName, input) => {
    if (opts.mode === 'consult') {
      // Consulta nunca altera nada nem pergunta ao Natan: só leitura dentro do projeto.
      return CONSULT_ALLOWED.has(toolName) && classifyToolCall({ toolName, input }, opts.cwd) === 'allow'
        ? { behavior: 'allow', updatedInput: input }
        : { behavior: 'deny', message: 'Modo consulta: só leitura.' }
    }
    if (opts.mode === 'lead') return leadDecision(opts, toolName, input)
    // A ferramenta do app é carregada sob demanda: o Claude Code passa por ToolSearch antes (spike da Fase 3B).
    if (opts.askAgent && toolName === AGENT_CALL_TOOL) return { behavior: 'allow', updatedInput: input }
    if ((opts.askAgent || opts.browser || opts.mcp?.length) && toolName === 'ToolSearch') return { behavior: 'allow', updatedInput: input }
    // MCPs instalados (spec mcps §3): leitura livre; escrita pede aprovação em qualquer nível, inclusive no Sozinho.
    const mcp = mcpToolAccess(opts.mcp ?? [], toolName)
    if (mcp === 'read') return { behavior: 'allow', updatedInput: input }
    if (mcp === 'write') return approveMcpWrite(opts, toolName, input)
    if (mcp === 'deny' && !(opts.browser && toolName.startsWith(BROWSER_TOOL_PREFIX)) && !(opts.askAgent && toolName === AGENT_CALL_TOOL)) {
      return { behavior: 'deny', message: 'Ferramenta de MCP não liberada para este agente.' }
    }
    // Cada ação no navegador é decidida lá dentro, olhando o site de verdade (browserService).
    if (opts.browser && toolName.startsWith(BROWSER_TOOL_PREFIX)) return { behavior: 'allow', updatedInput: input }
    if (toolName === 'AskUserQuestion') return askUserTool(opts, input)
    const call = { toolName, input }
    // Sozinho sem a barreira do sandbox age como Aceitar edições (design §4.1.1).
    const level = opts.autonomy?.() ?? 'accept_edits'
    // Comando que pede para rodar fora do sandbox não conta como protegido por ele.
    const sandboxed = !!opts.sandbox && (input as { dangerouslyDisableSandbox?: unknown }).dangerouslyDisableSandbox !== true
    const r = decide(call, opts.cwd, { level: level === 'autonomous' && !sandboxed ? 'accept_edits' : level, sandboxed })
    if (r.decision === 'allow') return { behavior: 'allow', updatedInput: input }
    const allowed = await opts.requestApproval({ toolName, summary: summarizeToolCall(call, opts.cwd), ...(r.reason ? { reason: r.reason } : {}) })
    return allowed ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: 'Natan negou este comando.' }
  }
}

/**
 * Uso do plano sem gastar pedido: sessão com entrada em stream que nunca manda mensagem + consulta de uso
 * (experimental no SDK — qualquer falha vira "sem dado"). Spike de uso.
 */
export async function pollClaudeUsage(queryFn: typeof query = query, now = Date.now, timeoutMs = 15_000): Promise<LimitWindow[]> {
  let release: (() => void) | undefined
  const idle = (async function* () { await new Promise<void>(r => { release = r }) })() as AsyncIterable<never>
  const abortController = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const q = queryFn({ prompt: idle, options: { abortController, cwd: homedir(), env: safeEnv(dropEnv), settingSources: [], strictMcpConfig: true, mcpServers: {}, plugins: [], skills: [], ...(executableFor('claude') ? { pathToClaudeCodeExecutable: executableFor('claude') } : {}) } })
  try {
    // API experimental: se não responder no prazo, desiste e encerra o processo ocioso.
    const u = await Promise.race([
      q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), timeoutMs) }),
    ])
    if (!u.rate_limits_available || !u.rate_limits) return []
    const at = now()
    return (Object.entries(u.rate_limits) as [string, { utilization: number | null; resets_at: string | null } | null][])
      .flatMap(([k, w]) => (WINDOW[k] && w && typeof w.utilization === 'number'
        ? [{ tool: 'claude' as const, window: WINDOW[k], utilization: Math.round(w.utilization), ...(w.resets_at ? { resetsAt: Date.parse(w.resets_at) } : {}), at }]
        : []))
  } catch {
    return []
  } finally {
    clearTimeout(timer)
    release?.()
    void q.interrupt?.().catch(() => {})
    abortController.abort()
  }
}

export class ClaudeAdapter implements AgentAdapter {
  async *run(opts: AdapterRunOptions): AsyncIterable<AgentEvent> {
    const abortController = new AbortController()
    const onAbort = () => abortController.abort()
    if (opts.signal.aborted) onAbort()
    opts.signal.addEventListener('abort', onAbort, { once: true })
    try {
      const q = query({ prompt: opts.prompt, options: { ...buildClaudeOptions(opts, makeCanUseTool(opts)), abortController } })
      for await (const msg of q) yield* mapClaudeMessage(msg, opts.cwd)
    } finally {
      opts.signal.removeEventListener('abort', onAbort)
    }
  }
}
