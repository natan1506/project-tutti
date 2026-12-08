import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { registerAgents, type ToolKind } from '@shared/agents'
import type { AutonomyLevel } from '@shared/autonomy'
import type { AgentEvent, RunEvent } from '@shared/events'
import { resolveAgentDefs, TRABALHO_SEED, type Profile } from '@shared/profiles'
import type { DelegationRequest } from '@shared/team'
import type { AdapterRunOptions, AgentAdapter } from '../../../src/main/adapters/types'
import { runGit } from '../../../src/main/git/git'
import { RunService } from '../../../src/main/runs/runService'
import { openStore } from '../../../src/main/store/db'
import type { Brain } from '../../../src/main/team/brain'
import { TeamService } from '../../../src/main/team/teamService'

// Mesmo perfil do esteira.test (ids próprios para não colidir com o Padrão).
const ID: Record<string, string> = { bussola: 'tb', forja: 'tf', lupa: 'tl', curinga: 'tc', radar: 'tr' }
const PROFILE: Profile = {
  ...TRABALHO_SEED, id: 'trab', coordinatorId: 'tb',
  agents: TRABALHO_SEED.agents.map(a => ({ ...a, id: ID[a.id] })),
  esteira: { cerebro: 'tb', executor: 'tf', tester: 'tl', reserva: 'tc', maxVoltas: 2 },
}
registerAgents(resolveAgentDefs(PROFILE))

class Fake implements AgentAdapter {
  calls: AdapterRunOptions[] = []
  fail = false
  async *run(o: AdapterRunOptions): AsyncGenerator<AgentEvent> {
    this.calls.push(o)
    if (this.fail) { yield { type: 'error', message: 'Codex Exec exited with code 1: Error loading config.toml' }; return }
    if (o.agent.id === 'tf' || o.agent.id === 'tc') {
      mkdirSync(o.cwd, { recursive: true })
      writeFileSync(join(o.cwd, 'soma.js'), `// ${this.calls.length}\n`)
      yield { type: 'text', text: 'Fiz soma.js.' }
    } else yield { type: 'text', text: 'Teste passou.' }
    yield { type: 'done' }
  }
}

const noBrain = {} as Brain

async function setup(o: { ready?: (t: ToolKind, id?: string) => boolean; autonomy?: AutonomyLevel; approve?: boolean; fail?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'deleg-'))
  await runGit(dir, ['init', '-q']); writeFileSync(join(dir, 'README.md'), 'x\n')
  const store = openStore(':memory:')
  const conv = store.createConversation(store.upsertProject(dir).id, 't')
  const emitted: { runId: string; ev: RunEvent }[] = []
  const fake = new Fake()
  fake.fail = !!o.fail
  const adapters = { claude: fake, codex: fake, gemini: fake, opencode: fake }
  const toolReady = async (t: ToolKind) => o.ready?.(t) ?? true
  const runs = new RunService({ store, adapters, emit: (runId, ev) => emitted.push({ runId, ev }), homeDir: mkdtempSync(join(tmpdir(), 'h-')), toolReady, autonomyFor: () => o.autonomy ?? 'autonomous' })
  const team = new TeamService({ runs, store, brain: noBrain, adapters, toolReady, emit: () => {}, profileOf: () => PROFILE })
  const parent = runs.open({ projectPath: dir, conversationId: conv.id, agentId: 'tb', prompt: 'líder' }, false)
  // Aprovação: responde a cada pedido de aprovação registrado no pai.
  const answered = new Set<string>()
  const timer = setInterval(() => {
    for (const { runId, ev } of emitted) if (runId === parent && ev.type === 'approval_request' && !answered.has(ev.id)) { answered.add(ev.id); runs.respondApproval(ev.id, o.approve ?? true) }
  }, 5)
  const delegate = async (req: DelegationRequest, planOnly = false) => {
    try {
      return await team.delegate(parent, { projectPath: dir, conversationId: conv.id, prompt: 'líder', profileId: 'trab', planOnly }, new AbortController().signal, req)
    } finally { clearInterval(timer) }
  }
  const childAgents = () => store.listChildren(parent).map(r => r.agentId)
  return { delegate, childAgents, emitted, parent }
}

describe('passar ao time', () => {
  it('consulta: só o executor, e a resposta dele volta', async () => {
    const t = await setup()
    expect(await t.delegate({ tipo: 'consulta', tarefa: 'o que tem em soma.js?' })).toBe('Fiz soma.js.')
    expect(t.childAgents()).toEqual(['tf'])
  })

  it('mudança: executor, tester e verificação, tudo no relatório', async () => {
    const t = await setup()
    const out = await t.delegate({ tipo: 'mudanca', tarefa: 'crie soma.js', comando: 'ls' })
    expect(t.childAgents()).toEqual(['tf', 'tl'])
    expect(out).toContain('Executor (Forja)')
    expect(out).toContain('Tester (Lupa)')
    expect(out).toContain('Verificação:')
  })

  it('só plano recusa mudança sem chamar ninguém', async () => {
    const t = await setup()
    const out = await t.delegate({ tipo: 'mudanca', tarefa: 'crie soma.js' }, true)
    expect(out.startsWith('Modo só plano')).toBe(true)
    expect(t.childAgents()).toEqual([])
  })

  it('pedir permissão: negado não chama ninguém', async () => {
    const t = await setup({ autonomy: 'ask_all', approve: false })
    expect(await t.delegate({ tipo: 'pequena', tarefa: 'ajuste uma linha' })).toBe('O Natan não aprovou passar isto ao time.')
    expect(t.childAgents()).toEqual([])
  })

  it('passo que falha devolve ao líder o erro de verdade', async () => {
    const t = await setup({ fail: true })
    expect(await t.delegate({ tipo: 'pequena', tarefa: 'ajuste' })).toBe('Parei porque o Forja falhou: Codex Exec exited with code 1: Error loading config.toml')
  })

  it('executor indisponível cai na reserva', async () => {
    const t = await setup({ ready: tool => tool !== 'codex' })
    await t.delegate({ tipo: 'pequena', tarefa: 'ajuste uma linha' })
    expect(t.childAgents()).toEqual(['tc'])
  })
})
