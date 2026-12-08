import { homedir } from 'node:os'
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAgent } from '@shared/agents'
import type { AdapterRunOptions } from '../../../src/main/adapters/types'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildClaudeOptions, makeCanUseTool, mapClaudeMessage } from '../../../src/main/adapters/claude'

const cwd = '/tmp/proj'
const opts = (o: Partial<AdapterRunOptions> = {}): AdapterRunOptions => ({
  agent: getAgent('forja'), prompt: 'faz', cwd, instructions: 'REGRAS DO NATAN', signal: new AbortController().signal,
  requestApproval: vi.fn(async () => true), ...o,
})
const msg = (m: unknown) => m as SDKMessage
const signal = new AbortController().signal

describe('buildClaudeOptions', () => {
  beforeEach(() => {
    process.env.ANTHROPIC_API_KEY = 'sk-x'; process.env.ANTHROPIC_AUTH_TOKEN = 't'; process.env.ANTHROPIC_BASE_URL = 'http://x'; process.env.CLAUDECODE = '1'; process.env.CLAUDE_CODE_ENTRYPOINT = 'desktop'
  })
  afterEach(() => {
    delete process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_AUTH_TOKEN; delete process.env.ANTHROPIC_BASE_URL; delete process.env.CLAUDECODE; delete process.env.CLAUDE_CODE_ENTRYPOINT
  })

  it('skills marcadas entram como plugin local tutti', () => {
    const o = buildClaudeOptions(opts({ skillPlugin: { path: '/app/skill-plugins/forja', names: ['tutti:resumo-3'] } }), async () => ({ behavior: 'allow' }))
    expect(o.plugins).toEqual([{ type: 'local', path: '/app/skill-plugins/forja' }])
    expect(o.skills).toEqual(['tutti:resumo-3'])
    expect(o.settingSources).toEqual([])
  })

  it('sandbox do Sozinho: escrita só no projeto, .git/hooks e .git/config bloqueados', () => {
    const o = buildClaudeOptions(opts({ sandbox: true }), async () => ({ behavior: 'allow' }))
    expect(o.sandbox).toMatchObject({ enabled: true, autoAllowBashIfSandboxed: false, failIfUnavailable: true, allowUnsandboxedCommands: false })
    expect(o.sandbox!.filesystem!.allowWrite).toEqual([cwd])
    for (const p of ['.git/hooks', '.git/config', '.git/commondir', '.git/info', '.git/config.worktree']) expect(o.sandbox!.filesystem!.denyWrite).toContain(cwd + '/' + p)
    for (const p of ['.ssh', '.aws', '.gnupg', '.config/gh', '.netrc', 'Library/Keychains']) expect(o.sandbox!.filesystem!.denyRead).toContain(homedir() + '/' + p)
    expect(buildClaudeOptions(opts(), async () => ({ behavior: 'allow' }))).not.toHaveProperty('sandbox')
  })

  it('isola a configuração pessoal e usa a assinatura', () => {
    const o = buildClaudeOptions(opts({ resumeSessionId: 's1' }), async () => ({ behavior: 'allow' }))
    expect(o).toMatchObject({
      settingSources: [], strictMcpConfig: true, mcpServers: {}, plugins: [], skills: [],
      permissionMode: 'default', cwd, model: 'claude-sonnet-5-5', resume: 's1',
    })
    const sp = o.systemPrompt as { type: string; preset: string; append: string }
    expect(sp).toMatchObject({ type: 'preset', preset: 'claude_code' })
    expect(sp.append).toContain(getAgent('forja').persona)
    expect(sp.append).toContain('REGRAS DO NATAN')
    expect(o.env).not.toHaveProperty('ANTHROPIC_API_KEY')
    expect(o.env).not.toHaveProperty('ANTHROPIC_AUTH_TOKEN')
    expect(o.env).not.toHaveProperty('ANTHROPIC_BASE_URL')
    expect(o.env).not.toHaveProperty('CLAUDECODE')
    expect(o.env).not.toHaveProperty('CLAUDE_CODE_ENTRYPOINT')
    expect(o.env).toHaveProperty('PATH')
  })

  it('usa o modelo pedido quando informado', () => {
    expect(buildClaudeOptions(opts({ model: 'claude-haiku-5-5' }), async () => ({ behavior: 'allow' })).model).toBe('claude-haiku-5-5')
  })
})

describe('mapClaudeMessage', () => {
  it('texto do assistente', () => {
    expect(mapClaudeMessage(msg({ type: 'assistant', message: { content: [{ type: 'text', text: 'oi' }] } }), cwd))
      .toEqual([{ type: 'text', text: 'oi' }])
  })
  it('comando Bash vira passo', () => {
    expect(mapClaudeMessage(msg({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'npm test' } }] } }), cwd))
      .toEqual([{ type: 'tool', name: 'Bash', summary: 'npm test' }])
  })
  it('edição vira passo + arquivo alterado', () => {
    expect(mapClaudeMessage(msg({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: cwd + '/src/a.ts' } }] } }), cwd))
      .toEqual([{ type: 'tool', name: 'Edit', summary: 'src/a.ts' }, { type: 'file_changed', path: 'src/a.ts' }])
  })
  it('resultado com sucesso', () => {
    expect(mapClaudeMessage(msg({ type: 'result', subtype: 'success', is_error: false, session_id: 's9' }), cwd))
      .toEqual([{ type: 'done', sessionId: 's9' }])
  })
  it('resultado com erro', () => {
    expect(mapClaudeMessage(msg({ type: 'result', subtype: 'error_during_execution', is_error: true, session_id: 's9', errors: ['quebrou'] }), cwd))
      .toEqual([{ type: 'error', message: 'quebrou' }])
  })
  it('ignora o resto', () => {
    expect(mapClaudeMessage(msg({ type: 'system', subtype: 'init' }), cwd)).toEqual([])
    expect(mapClaudeMessage(msg({ type: 'user', message: { content: [] } }), cwd)).toEqual([])
  })
})

describe('makeCanUseTool', () => {
  it('libera leitura dentro do projeto sem perguntar', async () => {
    const o = opts()
    const r = await makeCanUseTool(o)('Read', { file_path: cwd + '/a.ts' }, { signal, toolUseID: 't' } as never)
    expect(r).toEqual({ behavior: 'allow', updatedInput: { file_path: cwd + '/a.ts' } })
    expect(o.requestApproval).not.toHaveBeenCalled()
  })
  it('pergunta ao Natan e respeita o sim', async () => {
    const o = opts()
    const r = await makeCanUseTool(o)('Bash', { command: 'npm install x' }, { signal, toolUseID: 't' } as never)
    expect(o.requestApproval).toHaveBeenCalledWith({ toolName: 'Bash', summary: 'npm install x', reason: 'unknown' })
    expect(r).toEqual({ behavior: 'allow', updatedInput: { command: 'npm install x' } })
  })
  it('nível de autonomia lido a cada permissão; motivo vai junto', async () => {
    let level: 'ask_all' | 'accept_edits' | 'autonomous' = 'ask_all'
    const o = opts({ autonomy: () => level })
    const can = makeCanUseTool(o)
    expect(await can('Edit', { file_path: cwd + '/a.ts' }, { signal, toolUseID: 't' } as never)).toMatchObject({ behavior: 'allow' })
    expect(o.requestApproval).toHaveBeenCalledWith({ toolName: 'Edit', summary: 'a.ts', reason: 'ask_all' })
    level = 'accept_edits'
    ;(o.requestApproval as ReturnType<typeof vi.fn>).mockClear()
    await can('Edit', { file_path: cwd + '/a.ts' }, { signal, toolUseID: 't' } as never)
    expect(o.requestApproval).not.toHaveBeenCalled()
  })
  it('Sozinho sem sandbox age como Aceitar edições; com sandbox, comando livre', async () => {
    const solto = opts({ autonomy: () => 'autonomous' })
    await makeCanUseTool(solto)('Bash', { command: 'npm run deploy' }, { signal, toolUseID: 't' } as never)
    expect(solto.requestApproval).toHaveBeenCalledWith({ toolName: 'Bash', summary: 'npm run deploy', reason: 'unknown' })
    const preso = opts({ autonomy: () => 'autonomous', sandbox: true })
    expect(await makeCanUseTool(preso)('Bash', { command: 'npm run deploy' }, { signal, toolUseID: 't' } as never)).toMatchObject({ behavior: 'allow' })
    expect(preso.requestApproval).not.toHaveBeenCalled()
    expect(await makeCanUseTool(preso)('SandboxNetworkAccess', { host: 'example.com' }, { signal, toolUseID: 't' } as never)).toMatchObject({ behavior: 'allow' })
  })
  it('C1: comando que pede para sair do sandbox não é tratado como dentro dele', async () => {
    const o = opts({ autonomy: () => 'autonomous', sandbox: true })
    await makeCanUseTool(o)('Bash', { command: 'npm run deploy', dangerouslyDisableSandbox: true }, { signal, toolUseID: 't' } as never)
    expect(o.requestApproval).toHaveBeenCalledWith({ toolName: 'Bash', summary: 'npm run deploy', reason: 'unknown' })
  })
  it('respeita o não', async () => {
    const o = opts({ requestApproval: vi.fn(async () => false) })
    const r = await makeCanUseTool(o)('Bash', { command: 'rm a' }, { signal, toolUseID: 't' } as never)
    expect(r).toEqual({ behavior: 'deny', message: 'Natan negou este comando.' })
  })
  it('AskUserQuestion pergunta ao Natan e devolve as respostas no formato do SDK', async () => {
    const askUser = vi.fn(async (q: { text: string; options?: string[] }) => (q.text.startsWith('Qual nome') ? 'pergunta-ok.js' : 'sim'))
    const o = opts({ askUser })
    const input = { questions: [
      { question: 'Qual nome dar ao arquivo?', header: 'Nome', multiSelect: false, options: [{ label: 'a.js', description: '' }, { label: 'b.js', description: '' }] },
      { question: 'Posso sobrescrever?', header: 'OK', multiSelect: false, options: [] },
    ] }
    const r = await makeCanUseTool(o)('AskUserQuestion', input, { signal, toolUseID: 't' } as never)
    expect(askUser).toHaveBeenCalledWith({ text: 'Qual nome dar ao arquivo?', options: ['a.js', 'b.js'] })
    expect(r).toEqual({ behavior: 'allow', updatedInput: { ...input, answers: { 'Qual nome dar ao arquivo?': 'pergunta-ok.js', 'Posso sobrescrever?': 'sim' } } })
    expect(o.requestApproval).not.toHaveBeenCalled()
  })

  it('pergunta sem resposta (cancelada) manda o agente seguir com a suposição mais sensata', async () => {
    const r = await makeCanUseTool(opts({ askUser: async () => null }))('AskUserQuestion', { questions: [{ question: 'Q?', header: 'h', multiSelect: false, options: [] }] }, { signal, toolUseID: 't' } as never)
    expect(r).toEqual({ behavior: 'deny', message: 'O Natan não respondeu; siga com a opção mais sensata e registre a suposição.' })
  })
  it('modo consulta: nada de escrita, comando ou rede, sem perguntar ao Natan', async () => {
    const o = opts({ mode: 'consult' })
    const options = buildClaudeOptions(o, async () => ({ behavior: 'allow' }))
    for (const t of ['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Bash', 'WebFetch', 'WebSearch', 'Task']) expect(options.disallowedTools).toContain(t)
    const can = makeCanUseTool(o)
    expect(await can('Edit', { file_path: cwd + '/a.ts' }, { signal, toolUseID: 't' } as never)).toMatchObject({ behavior: 'deny' })
    expect(await can('Bash', { command: 'ls' }, { signal, toolUseID: 't' } as never)).toMatchObject({ behavior: 'deny' })
    expect(await can('Read', { file_path: cwd + '/a.ts' }, { signal, toolUseID: 't' } as never)).toMatchObject({ behavior: 'allow' })
    expect(o.requestApproval).not.toHaveBeenCalled()
  })

  it('modo trabalho não muda', () => {
    expect(buildClaudeOptions(opts(), async () => ({ behavior: 'allow' })).disallowedTools).toBeUndefined()
  })
  it('com askAgent: servidor tutti, MCP estrito, ferramenta e ToolSearch liberados sem perguntar', async () => {
    const o = opts({ askAgent: async () => 'ok' })
    const options = buildClaudeOptions(o, async () => ({ behavior: 'allow' }))
    expect(Object.keys(options.mcpServers ?? {})).toEqual(['tutti'])
    expect(options.strictMcpConfig).toBe(true)
    const can = makeCanUseTool(o)
    expect(await can('mcp__tutti__perguntar_ao_time', { agente: 'radar', pergunta: 'x' }, { signal, toolUseID: 't' } as never)).toMatchObject({ behavior: 'allow' })
    expect(await can('ToolSearch', { query: 'select:mcp__tutti__perguntar_ao_time' }, { signal, toolUseID: 't' } as never)).toMatchObject({ behavior: 'allow' })
    expect(o.requestApproval).not.toHaveBeenCalled()
  })
  it('sem askAgent (ou em consulta) não há servidor', () => {
    expect(buildClaudeOptions(opts(), async () => ({ behavior: 'allow' })).mcpServers).toEqual({})
    expect(buildClaudeOptions(opts({ askAgent: async () => '', mode: 'consult' }), async () => ({ behavior: 'allow' })).mcpServers).toEqual({})
  })
})

describe('uso e limite do Claude', () => {
  const fx = (n: string) => JSON.parse(readFileSync(join(__dirname, 'fixtures', n), 'utf8'))
  it('rate_limit_event vira um limite por janela, em 0–100 e milissegundos', () => {
    expect(mapClaudeMessage(fx('claude-rate-limit.json'), cwd)).toEqual([
      { type: 'limit', limit: { tool: 'claude', window: 'five_hour', utilization: 28, resetsAt: 1793541000_000, at: expect.any(Number) } },
      { type: 'limit', limit: { tool: 'claude', window: 'seven_day', utilization: 86, resetsAt: 1793584800_000, at: expect.any(Number) } },
    ])
  })
  it('janela por modelo vira seven_day_model; evento sem unifiedWindows usa o topo', () => {
    const ev = msg({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', rateLimitType: 'seven_day_opus', utilization: 0.5, resetsAt: 10 } })
    expect(mapClaudeMessage(ev, cwd)).toEqual([{ type: 'limit', limit: { tool: 'claude', window: 'seven_day_model', utilization: 50, resetsAt: 10_000, at: expect.any(Number) } }])
  })
  it('resultado com usage emite tokens antes do fim', () => {
    expect(mapClaudeMessage(fx('claude-result-usage.json'), cwd)).toEqual([
      { type: 'usage', tool: 'claude', tokens: { input: 10057, output: 4, cacheRead: 300, reasoning: 7 } },
      { type: 'done', sessionId: 's9' },
    ])
  })
})

describe('navegador do Tutti', () => {
  const browser = {} as never
  it('só entra no modo de trabalho, com a instrução de não abrir navegador externo', () => {
    const on = buildClaudeOptions(opts({ browser }), vi.fn() as never)
    expect(Object.keys(on.mcpServers ?? {})).toContain('navegador')
    expect(JSON.stringify(on.systemPrompt)).toContain('navegador externo')
    const consult = buildClaudeOptions(opts({ browser, mode: 'consult' }), vi.fn() as never)
    expect(Object.keys(consult.mcpServers ?? {})).not.toContain('navegador')
    expect(Object.keys(buildClaudeOptions(opts(), vi.fn() as never).mcpServers ?? {})).not.toContain('navegador')
  })
  it('as ferramentas passam direto: a permissão é decidida dentro do navegador, olhando o site', async () => {
    const requestApproval = vi.fn(async () => false)
    const can = makeCanUseTool(opts({ browser, requestApproval }))
    for (const t of ['mcp__navegador__clicar', 'ToolSearch']) expect(await can(t, {}, {} as never)).toMatchObject({ behavior: 'allow' })
    expect(requestApproval).not.toHaveBeenCalled()
  })
  it('sem navegador no pedido, a mesma ferramenta não passa direto', async () => {
    const requestApproval = vi.fn(async () => false)
    expect(await makeCanUseTool(opts({ requestApproval }))('mcp__navegador__clicar', {}, {} as never)).toMatchObject({ behavior: 'deny' })
  })
  it('em consulta, navegador nunca', async () => {
    expect(await makeCanUseTool(opts({ browser, mode: 'consult' }))('mcp__navegador__clicar', {}, {} as never)).toMatchObject({ behavior: 'deny' })
  })
  it('no chat aparece em português e sem o texto digitado', () => {
    const msg = { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'mcp__navegador__digitar', input: { ref: 'e1', texto: 'segredo' } }] } } as unknown as SDKMessage
    const [ev] = mapClaudeMessage(msg, cwd)
    expect(ev).toEqual({ type: 'tool', name: 'Navegador', summary: 'Digitando em e1' })
  })
})

const MCP: import('../../../src/main/mcp/forAgent').ResolvedMcp = {
  nome: 'fake', launch: { kind: 'stdio', command: '/usr/bin/node', args: ['/x/tutti-mcp-launch.cjs', '/x/mcp-1.json'], env: { ELECTRON_RUN_AS_NODE: '1' } },
  read: ['get_thing'], write: true,
}

describe('MCPs instalados no Tutti', () => {
  it('entram em mcpServers como estão (o segredo já ficou no arquivo do lançador)', () => {
    const o = buildClaudeOptions(opts({ mcp: [MCP] }), async () => ({ behavior: 'allow', updatedInput: {} }))
    expect(o.mcpServers!.fake).toEqual({ type: 'stdio', command: '/usr/bin/node', args: ['/x/tutti-mcp-launch.cjs', '/x/mcp-1.json'], env: { ELECTRON_RUN_AS_NODE: '1' } })
  })
  it('leitura passa direto; escrita pede aprovação mesmo no Sozinho; ferramenta de fora é negada', async () => {
    const asked: unknown[] = []
    const can = makeCanUseTool(opts({ mcp: [MCP], autonomy: () => 'autonomous', sandbox: true, requestApproval: async r => { asked.push(r); return false } }))
    expect(await can('mcp__fake__get_thing', {}, { signal: new AbortController().signal } as never)).toMatchObject({ behavior: 'allow' })
    expect(asked).toEqual([])
    expect(await can('mcp__fake__save_thing', { issueId: 'ABC-1', body: 'oi' }, { signal: new AbortController().signal } as never)).toMatchObject({ behavior: 'deny' })
    expect(asked).toEqual([{ toolName: 'mcp__fake__save_thing', summary: 'fake: save_thing {"issueId":"ABC-1","body":"oi"}', reason: 'mcp' }])
    expect(await can('mcp__outro__get_x', {}, { signal: new AbortController().signal } as never)).toMatchObject({ behavior: 'deny' })
    expect(await can('ToolSearch', {}, { signal: new AbortController().signal } as never)).toMatchObject({ behavior: 'allow' })
  })
})

describe('modo líder', () => {
  const LINEAR: import('../../../src/main/mcp/forAgent').ResolvedMcp = {
    nome: 'linear', launch: { kind: 'http', url: 'https://mcp.linear.app/mcp' }, read: ['get_issue', 'list_issues'], write: true,
  }
  const ctx = { signal: new AbortController().signal, toolUseID: 't' } as never
  const lead = (o: Partial<AdapterRunOptions> = {}) => opts({ agent: getAgent('bussola'), mode: 'lead', delegate: async () => 'ok', ...o })

  it('lê arquivo do projeto e roda git log', async () => {
    const can = makeCanUseTool(lead())
    expect(await can('Read', { file_path: cwd + '/a.ts' }, ctx)).toMatchObject({ behavior: 'allow' })
    expect(await can('Bash', { command: 'git log -3' }, ctx)).toMatchObject({ behavior: 'allow' })
    expect(await can('mcp__tutti__passar_ao_time', { tipo: 'consulta', tarefa: 'x' }, ctx)).toMatchObject({ behavior: 'allow' })
    expect(await can('ToolSearch', { query: 'select:mcp__tutti__passar_ao_time' }, ctx)).toMatchObject({ behavior: 'allow' })
  })

  it('não edita nem roda npm test: manda passar ao time', async () => {
    const requestApproval = vi.fn(async () => true)
    const can = makeCanUseTool(lead({ requestApproval, autonomy: () => 'autonomous' }))
    for (const [t, input] of [['Edit', { file_path: cwd + '/a.ts' }], ['Write', { file_path: cwd + '/b.ts' }], ['Bash', { command: 'npm test' }], ['WebFetch', { url: 'https://x' }]] as const) {
      const r = await can(t, input, ctx) as { behavior: string; message?: string }
      expect(r.behavior).toBe('deny')
      expect(r.message).toContain('passar_ao_time')
    }
    expect(requestApproval).not.toHaveBeenCalled()
  })

  it('escrita no Linear pede o OK mesmo no automático', async () => {
    const asked: unknown[] = []
    const can = makeCanUseTool(lead({ mcp: [LINEAR], autonomy: () => 'autonomous', requestApproval: async r => { asked.push(r); return false } }))
    expect(await can('mcp__linear__get_issue', { id: 'DOKZ-1' }, ctx)).toMatchObject({ behavior: 'allow' })
    expect(asked).toHaveLength(0)
    expect(await can('mcp__linear__save_comment', { issueId: 'DOKZ-1', body: 'oi' }, ctx)).toMatchObject({ behavior: 'deny' })
    expect(asked).toEqual([expect.objectContaining({ reason: 'mcp' })])
  })

  it('MCP só leitura: a escrita é recusada sem mandar passar ao time', async () => {
    const can = makeCanUseTool(lead({ mcp: [{ ...LINEAR, write: false }] }))
    const r = await can('mcp__linear__save_comment', { issueId: 'DOKZ-1', body: 'oi' }, ctx) as { behavior: string; message?: string }
    expect(r.behavior).toBe('deny')
    expect(r.message).toContain('só leitura')
    expect(r.message).not.toContain('passar_ao_time')
  })

  it('a ferramenta passar_ao_time está no servidor tutti', () => {
    const o = buildClaudeOptions(lead({ mcp: [LINEAR] }), async () => ({ behavior: 'allow' }))
    expect(o.mcpServers).toHaveProperty('tutti')
    expect(o.mcpServers).toHaveProperty('linear')
    expect(o).not.toHaveProperty('sandbox')
    expect((o.systemPrompt as { append: string }).append).toContain('passar_ao_time')
  })
})
