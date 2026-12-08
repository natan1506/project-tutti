import { homedir } from 'node:os'
import { getAgent, type AgentDef, type AgentId, type ToolKind } from '@shared/agents'
import type { ApprovalReason, AutonomyLevel } from '@shared/autonomy'
import type { RunEvent, RunStatus } from '@shared/events'
import type { Esteira, Profile } from '@shared/profiles'
import type { EsteiraPlan, EsteiraReview } from '@shared/team'
import type { LimitWindow } from '@shared/usage'
import { loadInstructions } from '../instructions/loadInstructions'
import { loadProjectMemory } from '../instructions/userContext'
import type { RunService } from '../runs/runService'
import type { Store } from '../store/db'
import type { Brain, UsageSink } from './brain'
import { parseEsteiraPlan, parseEsteiraReview } from './parse'
import { executorPrompt, testerPrompt } from './prompts'
import { makeTeamSteps, type StepStop } from './delegation'
import type { TeamStartInput } from './teamService'

// Esteira (spec tutti-terminal §3): cérebro → executor → tester → cérebro, com no máximo `maxVoltas` devoluções.
// Nesta entrega o cérebro só troca de agente por disponibilidade (fora do ar, sem login, esgotado).

const TOOL_NAME: Record<ToolKind, string> = { claude: 'Claude', codex: 'Codex', gemini: 'Antigravity', opencode: 'opencode' }
const DAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']

/** "seg 09h" / "seg 09h30". */
export function quando(ts: number): string {
  const d = new Date(ts)
  const mm = d.getMinutes()
  return `${DAYS[d.getDay()]} ${String(d.getHours()).padStart(2, '0')}h${mm ? String(mm).padStart(2, '0') : ''}`
}

/** O cérebro está sem limite? Qualquer janela da ferramenta em 100% que ainda não renovou. */
export function brainOut(limits: LimitWindow[], tool: ToolKind, now: number): { out: false } | { out: true; until?: number } {
  const hit = limits.filter(l => l.tool === tool && l.utilization >= 100 && (l.resetsAt === undefined || l.resetsAt > now))
  if (!hit.length) return { out: false }
  const until = Math.max(...hit.map(l => l.resetsAt ?? 0))
  return until > 0 ? { out: true, until } : { out: true }
}

export { pickForRole } from './delegation'

export interface EsteiraCtx {
  parentId: string
  input: TeamStartInput
  profile: Profile
  signal: AbortSignal
  active: Set<string>
  runs: RunService
  store: Store
  brain: Brain
  /** Cérebro de outro agente (quem assume quando o titular fica sem limite). */
  brainFor?(agent: AgentDef): Brain
  say(ev: RunEvent): void
  autonomy: AutonomyLevel
  waitPlan(): Promise<boolean>
  /** Espera o filho (e quem o substituiu por limite); devolve o id final. */
  settle(id: string): Promise<string>
  now?: () => number
  /** Aprovação no pedido (para o comando de verificação que a política não libera sozinha). */
  approve?(req: { toolName: string; summary: string; reason?: ApprovalReason }): Promise<boolean>
  /** Pasta pessoal (instruções globais e memória do Claude Code); padrão: a do usuário. */
  homeDir?: string
}

/** Chama o cérebro e valida; uma nova tentativa se a resposta vier inválida. */
async function askBrain<T>(call: () => Promise<unknown>, parse: (raw: unknown) => T | null, signal: AbortSignal): Promise<T | null | 'abort'> {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal.aborted) return 'abort'
    let raw: unknown
    try { raw = await call() } catch { return signal.aborted ? 'abort' : null }
    if (signal.aborted) return 'abort'
    const parsed = parse(raw)
    if (parsed) return parsed
  }
  return null
}

export async function runEsteira(ctx: EsteiraCtx): Promise<RunStatus> {
  const { runs, store, signal, input, parentId, say } = ctx
  let brain = ctx.brain
  const e = ctx.profile.esteira!
  const cwd = input.projectPath
  let cerebro = e.cerebro as AgentId
  let brainAgent = getAgent(cerebro)
  const onUsage: UsageSink = ev => runs.recordUsage(parentId, cerebro, ev)
  const now = ctx.now ?? Date.now
  const failed = (msg: string): RunStatus => { say({ type: 'error', message: msg }); return 'error' }
  const brainFailed = () => failed(`O ${brainAgent.nome} não conseguiu planejar ou revisar. Tente de novo.`)
  /**
   * Cérebro sem limite: o primeiro do time (executor, tester, reserva) com limite e pronto assume — é para isso que o
   * time existe (quando o Claude acaba, os outros seguem). Só para se ninguém puder.
   */
  const checkBrain = async (): Promise<string | null> => {
    const s = brainOut(store.latestLimits(), brainAgent.tool, now())
    if (!s.out) return null
    const why = `${brainAgent.nome} (${TOOL_NAME[brainAgent.tool]}) sem limite${s.until ? ` até ${quando(s.until)}` : ''}`
    if (ctx.brainFor) {
      for (const id of [...new Set([e.executor, e.tester, e.reserva].filter(Boolean) as string[])]) {
        if (id === cerebro) continue
        const a = getAgent(id as AgentId)
        if (brainOut(store.latestLimits(), a.tool, now()).out || !(await runs.availability(id as AgentId)).ok) continue
        say({ type: 'esteira_swap', role: 'cerebro', from: cerebro, to: id as AgentId, reason: why })
        cerebro = id as AgentId
        brainAgent = a
        brain = ctx.brainFor(a)
        return null
      }
    }
    return `${why} e ninguém do time pode assumir — o time parou`
  }

  const out = await checkBrain()
  if (out) return failed(out)
  // O cérebro planeja com as mesmas regras do projeto que o executor recebe (CLAUDE.md, AGENTS.md e, se for Claude ou Codex, a memória).
  const trusted = brainAgent.transport.kind === 'cli' && (brainAgent.tool === 'claude' || brainAgent.tool === 'codex')
  const memory = trusted ? loadProjectMemory(cwd, ctx.homeDir ?? homedir()) : ''
  const instructions = [await loadInstructions(cwd, ctx.homeDir ?? homedir()), memory && `## Memória do projeto (Claude Code)\n\n${memory}`].filter(Boolean).join('\n\n')
  const plan = await askBrain<EsteiraPlan>(() => brain.plan({ cwd, prompt: input.prompt, cerebro, signal, onUsage, instructions }), parseEsteiraPlan, signal)
  if (plan === 'abort') return 'cancelled'
  if (!plan) return brainFailed()
  say({ type: 'esteira_plan', plan, volta: 0 })
  if (input.planOnly) {
    say({ type: 'text', text: 'Modo só plano: nada foi executado. Para executar, troque o modo (Shift+Tab) e peça de novo.' })
    return 'done'
  }

  if (ctx.autonomy !== 'autonomous' && !(await ctx.waitPlan())) {
    if (!signal.aborted) say({ type: 'text', text: 'Plano recusado; nada foi alterado.' })
    return 'cancelled'
  }

  const teamSteps = makeTeamSteps(ctx)
  /** Um passo parou: mostra o porquê como antes (erro de disponibilidade ou linha de texto). */
  const halt = (r: StepStop): RunStatus => {
    if (r.reason) say(r.asError ? { type: 'error', message: r.reason } : { type: 'text', text: r.reason })
    return r.stop
  }
  const step = async (role: 'executor' | 'tester', prompt: string) => {
    const r = await teamSteps.step(role, prompt, role === 'executor' ? plan.tarefa : `Testar: ${plan.pronto}`)
    return 'stop' in r ? { stop: halt(r) } : r
  }
  const verify = () => teamSteps.verify(plan.comando)

  // Consulta: o executor responde e a resposta vai direto ao Natan (sem tester, revisão nem segunda volta: economiza
  // o cérebro e o tempo num pedido que não muda nada).
  if (plan.consulta) {
    const ex = await step('executor', executorPrompt(plan))
    if ('stop' in ex) return ex.stop
    say({ type: 'text', text: ex.last || 'O executor não trouxe resposta.' })
    return 'done'
  }

  let feedback: string | undefined
  for (let volta = 0; ; volta++) {
    const ex = await step('executor', executorPrompt(plan, feedback))
    if ('stop' in ex) return ex.stop
    const te = await step('tester', testerPrompt(plan, ex.text))
    if ('stop' in te) return te.stop
    const check = await verify()
    if (signal.aborted) return 'cancelled'
    const outNow = await checkBrain()
    if (outNow) return failed(outNow)
    const answer = await askBrain<EsteiraReview>(
      () => brain.review({ cwd, prompt: input.prompt, plan, executor: ex.text, tester: te.text, cerebro, signal, onUsage, instructions, ...(check ? { check } : {}) }), parseEsteiraReview, signal)
    if (answer === 'abort') return 'cancelled'
    if (!answer) return brainFailed()
    // O "pronto" do cérebro só vale se a verificação real passou (não basta a palavra da IA).
    const review = answer.pronto && check && !check.ok
      ? { pronto: false, falta: `O comando \`${check.command}\` falhou (código ${check.exitCode}). Saída:\n${check.output.slice(-1200)}` }
      : answer
    say({ type: 'esteira_review', pronto: review.pronto, falta: review.falta, volta })
    if (review.pronto) return 'done'
    if (volta >= e.maxVoltas) {
      say({ type: 'text', text: `Parei depois de ${e.maxVoltas} voltas. Falta: ${review.falta}` })
      return 'error'
    }
    feedback = review.falta
  }
}
