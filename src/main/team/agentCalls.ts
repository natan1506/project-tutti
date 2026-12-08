import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import type { AgentDef, AgentId } from '@shared/agents'
import type { DelegationRequest } from '@shared/team'

// Spec §5.4: no meio do trabalho, um agente pode perguntar algo a quem o perfil marca como "pode ser consultado"
// (no Padrão, Radar e Lupa). Ferramenta própria do app, servida in-process ao Claude Agent SDK (spike da Fase 3B).

export type AskAgent = (to: AgentId, question: string) => Promise<string>

export const AGENT_CALL_TOOL = 'mcp__tutti__perguntar_ao_time'
export const agentCallShape = (ids: AgentId[]) => ({ agente: z.enum(ids as [string, ...string[]]), pergunta: z.string().min(1) })
export const AGENT_CALL_SHAPE = agentCallShape(['radar', 'lupa'])

export function agentCallHandler(ask: AskAgent) {
  return async (a: { agente: string; pergunta: string }) => ({ content: [{ type: 'text' as const, text: await ask(a.agente, a.pergunta) }] })
}

/** "Passar ao time" do líder (desenho terminal-conversa §3.1): devolve o relatório do time em texto. */
export type Delegate = (req: DelegationRequest) => Promise<string>
export const DELEGATE_TOOL = 'mcp__tutti__passar_ao_time'
export const DELEGATE_SHAPE = {
  tipo: z.enum(['mudanca', 'pequena', 'consulta']),
  tarefa: z.string().min(1),
  pronto: z.string().optional(),
  comando: z.string().optional(),
}
const DELEGATE_DESC = [
  'Passa trabalho ao time (executor e tester). Você não edita nem roda comandos: use esta ferramenta.',
  'tipo: "mudanca" (executor muda, tester confere, o Tutti roda o comando de verificação), "pequena" (só o executor, ajuste curto)',
  'ou "consulta" (o executor busca e responde, sem mudar nada). tarefa: o que fazer, com o contexto que o time precisa.',
  'pronto: como saber que ficou pronto. comando: o que rodar para conferir (ex.: npm test), só em mudança.',
].join(' ')

function agentCallTool(ask: AskAgent, targets?: AgentDef[]) {
  const list = targets?.length ? targets : null
  const desc = list
    ? `Pergunta algo a ${list.map(a => `${a.nome} (id ${a.id}: ${a.funcao})`).join(' ou ')}. Eles só leem e respondem.`
    : 'Pergunta algo ao Radar (pesquisa na web e em documentação) ou ao Lupa (revisão de código). Eles só leem e respondem.'
  return tool('perguntar_ao_time', desc, list ? agentCallShape(list.map(a => a.id)) : AGENT_CALL_SHAPE, agentCallHandler(ask))
}

/** Servidor `tutti` in-process com as ferramentas do app que este pedido recebe. */
export function makeTuttiServer(o: { askAgent?: AskAgent; consultable?: AgentDef[]; delegate?: Delegate }) {
  return createSdkMcpServer({
    name: 'tutti',
    tools: [
      ...(o.askAgent ? [agentCallTool(o.askAgent, o.consultable)] : []),
      ...(o.delegate ? [tool('passar_ao_time', DELEGATE_DESC, DELEGATE_SHAPE, async (a: DelegationRequest) =>
        ({ content: [{ type: 'text' as const, text: await o.delegate!(a) }] }))] : []),
    ],
  })
}

export function makeAgentCallTool(ask: AskAgent, targets?: AgentDef[]) {
  return makeTuttiServer({ askAgent: ask, ...(targets ? { consultable: targets } : {}) })
}
