import { getAgent, type AgentId } from '@shared/agents'
import type { RunStatus } from '@shared/events'
import type { DelegationRequest } from '@shared/team'
import { decide } from '../policy/commandPolicy'
import { runCheck, type CheckResult } from './check'
import type { Esteira } from '@shared/profiles'
import type { EsteiraCtx } from './esteira'
import { executorPrompt, testerPrompt } from './prompts'

// Passos do time (executor, tester, verificação), usados pela esteira e pela ferramenta "passar ao time" do líder
// (desenho terminal-conversa §3.1).

export type TeamStepsCtx = Pick<EsteiraCtx, 'parentId' | 'input' | 'profile' | 'signal' | 'active' | 'runs' | 'store' | 'say' | 'autonomy' | 'settle' | 'approve'>

/** `reason`: o porquê, para quem chamou mostrar (vazio quando foi cancelado); `asError`: falha de disponibilidade. */
export type StepStop = { stop: RunStatus; reason: string; asError?: boolean }
export type StepResult = { text: string; last: string; agentId: AgentId } | StepStop

/** Quem faz o papel agora: o titular se pronto; senão a reserva; senão ninguém. */
export function pickForRole(role: 'executor' | 'tester', e: Esteira, ready: (id: string) => boolean): { id: string; swappedFrom?: string } | null {
  const titular = e[role]
  if (ready(titular)) return { id: titular }
  if (e.reserva && ready(e.reserva)) return { id: e.reserva, swappedFrom: titular }
  return null
}

const childText = (texts: string[]) => texts.join('\n').slice(-4000)

export function makeTeamSteps(ctx: TeamStepsCtx) {
  const { runs, store, signal, input, parentId, say } = ctx
  const e = ctx.profile.esteira!
  const cwd = input.projectPath

  const readyIds = async () => {
    const ids = [e.executor, e.tester, ...(e.reserva ? [e.reserva] : [])]
    const ok = await Promise.all(ids.map(async id => ((await runs.availability(id as AgentId)).ok ? id : null)))
    return new Set(ok.filter(Boolean) as string[])
  }

  /** Roda um papel; devolve o texto do filho ou por que parou. */
  const step = async (role: 'executor' | 'tester', prompt: string, label: string): Promise<StepResult> => {
    const ready = await readyIds()
    const pick = pickForRole(role, e, id => ready.has(id))
    if (!pick) {
      const who = [e[role], e.reserva].filter(Boolean).map(id => getAgent(id as AgentId).nome).join(' e ')
      return { stop: 'error', asError: true, reason: `Ninguém disponível para ${role === 'executor' ? 'executar' : 'testar'}: ${who} ${e.reserva ? 'estão indisponíveis' : 'está indisponível'}.` }
    }
    if (pick.swappedFrom) {
      const hint = await runs.availability(pick.swappedFrom as AgentId)
      const reason = `${getAgent(pick.swappedFrom as AgentId).nome} indisponível${hint.ok ? '' : `: ${hint.hint}`}`
      say({ type: 'esteira_swap', role, from: pick.swappedFrom as AgentId, to: pick.id as AgentId, reason })
    }
    if (signal.aborted) return { stop: 'cancelled', reason: '' }
    const id = await runs.startChild({ projectPath: cwd, conversationId: input.conversationId, agentId: pick.id as AgentId, parentRunId: parentId, prompt, write: true })
    ctx.active.add(id)
    if (signal.aborted) runs.cancel(id)
    say({ type: 'child_started', runId: id, agentId: pick.id as AgentId, task: label })
    const final = await ctx.settle(id)
    ctx.active.delete(final)
    if (signal.aborted) return { stop: 'cancelled', reason: '' }
    const run = store.getRun(final)
    const agentId = (run?.agentId ?? pick.id) as AgentId
    const nome = getAgent(agentId).nome
    if (run?.status === 'error') {
      // O erro de verdade volta para quem decide (o líder ou o Natan na tela), não só "falhou".
      const err = store.listEvents(final).flatMap(ev => (ev.type === 'error' ? [ev.message.trim()] : [])).at(-1)
      return { stop: 'error', reason: `Parei porque o ${nome} falhou${err ? `: ${err.slice(0, 600)}` : '.'}` }
    }
    if (run?.status === 'cancelled') return { stop: 'cancelled', reason: `Parei porque o passo do ${nome} foi cancelado.` }
    const texts = store.listEvents(final).flatMap(ev => (ev.type === 'text' ? [ev.text] : []))
    return { text: childText(texts), last: texts.at(-1) ?? '', agentId }
  }

  /** Roda o critério de pronto depois do tester; pede aprovação se a política não liberar. */
  let warnedNoCheck = false
  const verify = async (comando: string | undefined): Promise<CheckResult | undefined> => {
    const note = (text: string) => { if (!warnedNoCheck) { warnedNoCheck = true; say({ type: 'notice', text }) } }
    if (!comando) { note('Sem comando de verificação: o pronto depende só da revisão do cérebro.'); return undefined }
    const level = ctx.autonomy === 'autonomous' ? 'accept_edits' : ctx.autonomy
    const d = decide({ toolName: 'Bash', input: { command: comando } }, cwd, { level, sandboxed: false })
    if (d.decision !== 'allow') {
      const ok = await ctx.approve?.({ toolName: 'Bash', summary: comando, ...(d.reason ? { reason: d.reason } : {}) }) ?? false
      if (!ok) { note('Você não liberou o comando de verificação: o pronto depende só da revisão do cérebro.'); return undefined }
    }
    const r = await runCheck(comando, cwd, signal)
    say({ type: 'esteira_check', ...r })
    return r
  }

  return { step, verify }
}

export type DelegationMode = 'ask' | 'auto' | 'plan'

const stopText = (s: StepStop) => s.reason || 'O pedido foi cancelado.'

/** A ferramenta "passar ao time": roda o tipo pedido e devolve, em texto, o que voltar ao líder. Nunca lança. */
export async function runDelegation(ctx: TeamStepsCtx & { mode(): DelegationMode }, req: DelegationRequest): Promise<string> {
  const changes = req.tipo !== 'consulta'
  if (changes && ctx.mode() === 'plan') return 'Modo só plano: não passe mudança ao time. Mostre o plano ao Natan e espere ele trocar o modo.'
  if (changes && ctx.mode() === 'ask') {
    const ok = await ctx.approve?.({ toolName: 'Passar ao time', summary: req.tarefa.slice(0, 400), reason: 'ask_all' }) ?? false
    if (!ok) return 'O Natan não aprovou passar isto ao time.'
  }
  const { step, verify } = makeTeamSteps(ctx)
  const plan = { tarefa: req.tarefa, pronto: req.pronto ?? 'feito como pedido', ...(req.comando ? { comando: req.comando } : {}), ...(req.tipo === 'consulta' ? { consulta: true } : {}) }
  try {
    const ex = await step('executor', executorPrompt(plan), req.tarefa)
    if ('stop' in ex) return stopText(ex)
    if (req.tipo !== 'mudanca') return ex.last || 'O executor não trouxe resposta.'
    const te = await step('tester', testerPrompt(plan, ex.text), `Testar: ${plan.pronto}`)
    const parts = [`Executor (${getAgent(ex.agentId).nome}): ${ex.last || '(sem resposta)'}`]
    if ('stop' in te) return [...parts, `Tester: ${stopText(te)}`].join('\n\n')
    parts.push(`Tester (${getAgent(te.agentId).nome}): ${te.last || '(sem resposta)'}`)
    const check = await verify(req.comando)
    parts.push(check
      ? `Verificação: \`${check.command}\` ${check.ok ? 'passou' : `falhou (código ${check.exitCode})`}\n${check.output.slice(-1200)}`
      : 'Verificação: nenhuma (sem comando ou não liberado).')
    return parts.join('\n\n')
  } catch (err) {
    return `O time não conseguiu: ${err instanceof Error ? err.message : String(err)}`
  }
}
