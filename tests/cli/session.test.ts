import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { AutonomyLevel } from '@shared/autonomy'
import type { AgentEvent } from '@shared/events'
import type { AdapterRunOptions, AgentAdapter } from '../../src/main/adapters/types'
import { createCore } from '../../src/main/core'
import { runGit } from '../../src/main/git/git'
import type { Brain } from '../../src/main/team/brain'
import { Session } from '../../src/cli/session'

const noCrypto = { isAvailable: () => false, encrypt: () => { throw new Error('x') }, decrypt: () => { throw new Error('x') } }
const brain = {
  triage: async () => null, lineup: async () => null,
  plan: async () => ({ tarefa: 'Criar soma.js', pronto: 'teste passa' }),
  review: async () => ({ pronto: true, falta: '' }),
} as Brain
type Lead = (o: AdapterRunOptions) => AsyncGenerator<AgentEvent>
/** Líder padrão: passa uma mudança ao time e responde. */
const passa: Lead = async function* (o) {
  await o.delegate!({ tipo: 'mudanca', tarefa: 'Criar soma.js', pronto: 'teste passa' })
  yield { type: 'text', text: 'Bússola trabalhou.' }
  yield { type: 'done' }
}
class Work implements AgentAdapter {
  calls: AdapterRunOptions[] = []
  constructor(private lead: Lead = passa) {}
  async *run(o: AdapterRunOptions): AsyncGenerator<AgentEvent> {
    this.calls.push(o)
    if (o.mode === 'lead') { yield* this.lead(o); return }
    if (o.mode !== 'consult') writeFileSync(join(o.cwd, 'soma.js'), 'x\n')
    yield { type: 'text', text: `${o.agent.nome} trabalhou.` }
    yield { type: 'done' }
  }
}

async function setup(o: { git?: boolean; autonomy?: AutonomyLevel; lead?: Lead } = {}) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "proj-")))
  if (o.git !== false) { await runGit(cwd, ['init', '-q']); writeFileSync(join(cwd, 'a.txt'), 'a\n') }
  let session: Session | undefined
  const w = new Work(o.lead)
  const core = await createCore({
    dataDir: mkdtempSync(join(tmpdir(), 'data-')), crypto: noCrypto, brain, homeDir: mkdtempSync(join(tmpdir(), 'h-')),
    adapters: { claude: w, codex: w, gemini: w, opencode: w }, toolReady: async () => true,
    emit: (id, ev) => session?.onEvent(id, ev),
  })
  core.store.setSetting(`autonomy:${cwd}`, o.autonomy ?? 'autonomous')
  session = await Session.open(core, cwd)
  const until = async (cond: () => boolean) => { for (let i = 0; i < 1000 && !cond(); i++) await new Promise(r => setTimeout(r, 10)) }
  const texts = () => session!.lines().map(l => l.text)
  const leadCalls = () => w.calls.filter(c => c.mode === 'lead')
  return { session, core, cwd, until, texts, w, leadCalls }
}

describe('sessão do terminal', () => {
  it('abre no perfil Trabalho e mostra os 4 agentes da esteira no placar', async () => {
    const t = await setup()
    expect(t.session.profileName()).toBe('Trabalho')
    expect(t.session.esteiraAgents().map(a => `${a.nome}:${a.tool}`)).toEqual(['Bússola:claude', 'Forja:codex', 'Lupa:codex', 'Curinga:opencode'])
    await t.core.close()
  })

  it('abre com a tela de entrada do Tutti', async () => {
    const t = await setup()
    expect(t.texts()[0].startsWith('╭')).toBe(true)
    expect(t.texts().slice(0, 7).join('\n')).toContain('█')
    expect(t.texts().join('\n')).toContain('Bússola (Claude) líder')
    await t.core.close()
  })

  it('texto livre vai ao líder, que passa ao time; as etapas viram linhas', async () => {
    const t = await setup()
    await t.session.run({ kind: 'send', text: 'crie soma' })
    await t.until(() => t.texts().some(l => l.startsWith('✻ Pronto')))
    expect(t.texts()).toEqual(expect.arrayContaining(['Forja  Criar soma.js', 'Lupa  Testar: teste passa', 'Bússola trabalhou.']))
    expect(t.texts().at(-1)).toMatch(/^✻ Pronto em \d+s · \d\d:\d\d$/)
    await t.core.close()
  })

  it('pedido, cada etapa e a resposta vêm separados por uma linha em branco', async () => {
    const t = await setup()
    await t.session.run({ kind: 'send', text: 'crie soma' })
    await t.until(() => t.texts().some(l => l.startsWith('✻ Pronto')))
    const x = t.texts()
    for (const start of ['crie soma', 'Forja  ', 'Lupa  ', 'Bússola trabalhou.']) {
      const i = x.findIndex(l => l.startsWith(start))
      expect(i, start).toBeGreaterThan(0)
      expect(x[i - 1], start).toBe('')
    }
    await t.core.close()
  })

  it('ao retomar, o trabalho de cada etapa aparece no lugar certo, antes do "Pronto."', async () => {
    const t = await setup()
    await t.session.run({ kind: 'send', text: 'crie soma' })
    await t.until(() => t.texts().some(l => l.startsWith('✻ Pronto')))
    const reopened = await Session.open(t.core, t.cwd)
    reopened.resume(reopened.historyView().find(h => h.title === 'crie soma')!.index)
    const lines = reopened.lines().map(l => l.text)
    const forja = lines.findIndex(l => l.includes('Forja: Forja trabalhou.'))
    expect(forja).toBeGreaterThan(lines.findIndex(l => l.startsWith('Forja  ')))
    expect(forja).toBeLessThan(lines.findIndex(l => l.startsWith('✻ Pronto')))
    await t.core.close()
  })

  it('a linha de cada etapa mostra só o começo da tarefa', async () => {
    const t = await setup()
    t.session.onEvent('x', { type: 'team_started' })
    const long = `Primeira linha da tarefa\n${'x'.repeat(300)}`
    const parent = t.core.store.createRun({ id: 'p', conversationId: t.session.conversationId, agentId: 'bussola', prompt: 'p', startedAt: 1, hasCheckpoint: false })
    t.session.onEvent(parent.id, { type: 'child_started', runId: 'c', agentId: 'forja', task: long })
    expect(t.texts().at(-1)).toBe('Forja  Primeira linha da tarefa')
    await t.core.close()
  })

  it('pedir permissão: passar a mudança ao time fica pendente e "s" segue', async () => {
    const t = await setup({ autonomy: 'ask_all' })
    await t.session.run({ kind: 'send', text: 'crie soma' })
    await t.until(() => t.session.pending()?.kind === 'approval')
    expect(t.session.pending()!.text).toContain('Passar ao time: Criar soma.js')
    t.session.answer('s')
    await t.until(() => t.texts().some(l => l.startsWith('✻ Pronto')))
    expect(t.session.pending()).toBeNull()
    await t.core.close()
  })

  it('/undo em pasta sem git avisa que não há o que desfazer', async () => {
    const t = await setup({ git: false })
    expect(await t.session.run({ kind: 'undo' })).toEqual({ message: 'Esta pasta não usa git: não há o que desfazer.' })
    await t.core.close()
  })

  it('/config executor Curinga muda a esteira salva', async () => {
    const t = await setup()
    await t.session.run({ kind: 'config', key: 'executor', value: 'curinga' })
    expect(t.session.esteiraAgents()[1].nome).toBe('Curinga')
    await t.core.close()
  })

  it('/config autonomia grava o nível do projeto; valor errado é recusado', async () => {
    const t = await setup()
    expect((await t.session.run({ kind: 'config', key: 'autonomia', value: 'xyz' })).message).toContain('ask_all')
    await t.session.run({ kind: 'config', key: 'autonomia', value: 'ask_all' })
    expect(t.core.store.getSetting(`autonomy:${t.cwd}`)).toBe('ask_all')
    await t.core.close()
  })

  it('/new começa outra conversa; o painel do /history lista as duas e retoma a escolhida', async () => {
    const t = await setup()
    const first = t.session.conversationId
    await t.session.run({ kind: 'new' })
    expect(t.session.conversationId).not.toBe(first)
    expect(await t.session.run({ kind: 'history' })).toEqual({ panel: 'history' })
    const rows = t.session.historyView()
    expect(rows).toHaveLength(2)
    expect(rows[0].current).toBe(true)
    t.session.resume(rows[1].index)
    expect(t.session.conversationId).toBe(first)
    await t.core.close()
  })

  it('/config sem argumento abre o painel; cada linha diz o valor e as opções', async () => {
    const t = await setup()
    expect(await t.session.run({ kind: 'config' })).toEqual({ panel: 'config' })
    const rows = t.session.configView()
    expect(rows.map(r => r.key)).toEqual(['cerebro', 'executor', 'tester', 'reserva', 'autonomia', 'voltas'])
    expect(rows[0]).toMatchObject({ label: 'Líder', value: 'Bússola', hint: 'Conversa com você e coordena o time' })
    const exec = rows.find(r => r.key === 'executor')!
    expect(exec).toMatchObject({ label: 'Executor', value: 'Forja' })
    expect(exec.hint.length).toBeGreaterThan(10)
    expect(exec.options.map(o => o.label)).toContain('Curinga')
    const auto = rows.find(r => r.key === 'autonomia')!
    expect(auto.options.map(o => o.value)).toEqual(['ask_all', 'accept_edits', 'autonomous'])
    expect(auto.options.every(o => o.label !== o.value)).toBe(true)
    expect(t.session.setConfig('executor', exec.options.find(o => o.label === 'Curinga')!.value)).toContain('Curinga')
    expect(t.session.configView().find(r => r.key === 'executor')!.value).toBe('Curinga')
    await t.core.close()
  })

  it('/agents e /usage abrem painéis com o time e o gasto', async () => {
    const t = await setup()
    expect(await t.session.run({ kind: 'agents' })).toEqual({ panel: 'agents' })
    expect(t.session.agentsView().map(a => `${a.nome}:${a.papel}`)).toEqual(['Bússola:líder', 'Forja:executor', 'Lupa:tester', 'Curinga:reserva', 'Radar:fora da esteira'])
    expect(await t.session.run({ kind: 'usage' })).toEqual({ panel: 'usage' })
    expect(t.session.usageView()).toMatchObject({ gasto: [], limites: expect.any(Array) })
    await t.core.close()
  })

  it('/clear limpa a tela e começa conversa nova, com a tela de entrada', async () => {
    const t = await setup()
    const first = t.session.conversationId
    t.session.say('algo')
    await t.session.run({ kind: 'clear' })
    expect(t.session.conversationId).not.toBe(first)
    expect(t.texts()[0].startsWith('╭')).toBe(true)
    expect(t.texts()).not.toContain('algo')
    await t.core.close()
  })

  it('resposta de comando vem num bloco: linha em branco e ⎿ na primeira linha', async () => {
    const t = await setup()
    t.session.reply('linha um\nlinha dois')
    expect(t.texts().slice(-3)).toEqual(['', '  ⎿ linha um', '    linha dois'])
    await t.core.close()
  })

  it('/exit pede para sair', async () => {
    const t = await setup()
    expect(await t.session.run({ kind: 'exit' })).toEqual({ exit: true })
    await t.core.close()
  })
})

describe('onde o tutti abre', () => {
  it('numa subpasta do repositório, o projeto é a raiz (mesma trava do app)', async () => {
    const t = await setup()
    const { mkdirSync } = await import('node:fs')
    mkdirSync(join(t.cwd, 'src'))
    const s = await Session.open(t.core, join(t.cwd, 'src'))
    expect(s.project.path).toBe(realpathSync(t.cwd))
    await t.core.close()
  })
  it('na pasta pessoal não roda o time', async () => {
    const t = await setup()
    const s = await Session.open(t.core, homedir())
    expect((await s.run({ kind: 'send', text: 'oi' })).message).toBe('Abra o tutti dentro da pasta de um projeto (não na pasta pessoal nem na raiz).')
    expect(t.core.store.listRuns(s.conversationId)).toEqual([])
    await t.core.close()
  })
})

describe('cores da conversa', () => {
  it('o que os agentes vão fazendo fica cinza; a resposta final vem formatada', async () => {
    const t = await setup()
    const p = t.core.store.createRun({ id: 'p', conversationId: t.session.conversationId, agentId: 'bussola', prompt: 'p', startedAt: 1, hasCheckpoint: false })
    const e = t.session.profile().esteira!
    t.session.onEvent(p.id, { type: 'child_started', runId: 'c', agentId: e.executor as never, task: 'faz' })
    t.core.store.createRun({ id: 'c', conversationId: t.session.conversationId, agentId: e.executor as never, prompt: 'faz', startedAt: 2, hasCheckpoint: false, parentRunId: 'p' })
    t.session.onEvent('c', { type: 'text', text: 'Vou olhar o **card**.' })
    expect(t.session.lines().at(-1)).toMatchObject({ color: 'gray', md: true, dim: true })
    t.session.onEvent(p.id, { type: 'text', text: '## Feito\n- item' })
    expect(t.session.lines().at(-1)).toMatchObject({ text: '## Feito\n- item', md: true })
    expect(t.session.lines().at(-2)?.text).toBe('')
    await t.core.close()
  })
})

describe('jeito do Claude Code', () => {
  it('ferramentas seguidas viram uma linha cinza com o resumo; texto no meio começa outra', async () => {
    const t = await setup()
    const p = t.core.store.createRun({ id: 'p', conversationId: t.session.conversationId, agentId: 'bussola', prompt: 'p', startedAt: 1, hasCheckpoint: false })
    for (const name of ['Bash', 'Bash', 'mcp__linear__get_issue', 'Bash', 'mcp__linear__list_comments', 'Read']) t.session.onEvent(p.id, { type: 'tool', name, summary: 'x' })
    expect(t.session.lines().at(-1)).toMatchObject({ text: 'Rodou 3 comandos, usou linear 2 vezes, leu 1 arquivo', color: 'gray' })
    expect(t.texts().filter(l => l.startsWith('Rodou'))).toHaveLength(1)
    t.session.onEvent(p.id, { type: 'text', text: 'olhei' })
    t.session.onEvent(p.id, { type: 'tool', name: 'Bash', summary: 'x' })
    expect(t.texts().at(-1)).toBe('Rodou 1 comando')
    await t.core.close()
  })
  it('a resposta do cérebro vem com ●', async () => {
    const t = await setup()
    const p = t.core.store.createRun({ id: 'p', conversationId: t.session.conversationId, agentId: 'bussola', prompt: 'p', startedAt: 1, hasCheckpoint: false })
    t.session.onEvent(p.id, { type: 'text', text: 'oi' })
    expect(t.session.lines().at(-1)).toMatchObject({ md: true, bullet: true })
    await t.core.close()
  })
  it('o seu pedido fica marcado como pedido (fundo cinza na tela)', async () => {
    const t = await setup()
    await t.session.run({ kind: 'send', text: 'faz' })
    expect(t.session.lines().find(l => l.text.includes('faz'))).toMatchObject({ prompt: true })
    await t.core.close()
  })
})

describe('modos (Shift+Tab)', () => {
  it('circula pedir permissão → automático → só plano, e grava no projeto', async () => {
    const t = await setup({ autonomy: 'ask_all' })
    expect(t.session.mode()).toBe('ask')
    expect(t.session.cycleMode()).toBe('auto')
    expect(t.core.store.getSetting(`autonomy:${t.cwd}`)).toBe('autonomous')
    expect(t.session.cycleMode()).toBe('plan')
    expect(t.session.cycleMode()).toBe('ask')
    expect(t.core.store.getSetting(`autonomy:${t.cwd}`)).toBe('ask_all')
    await t.core.close()
  })
  it('no modo só plano o líder não consegue passar mudança ao time', async () => {
    let refused = ''
    const t = await setup({ lead: async function* (o) {
      refused = await o.delegate!({ tipo: 'mudanca', tarefa: 'Criar soma.js' })
      yield { type: 'text', text: 'Plano: criar soma.js.' }
      yield { type: 'done' }
    } })
    expect(t.session.mode()).toBe('auto')
    t.session.cycleMode()
    expect(t.session.mode()).toBe('plan')
    await t.session.run({ kind: 'send', text: 'crie soma' })
    await t.until(() => t.texts().some(l => l.startsWith('✻ Pronto')))
    expect(refused.startsWith('Modo só plano')).toBe(true)
    expect(t.texts().some(l => l.startsWith('Forja  '))).toBe(false)
    await t.core.close()
  })
})

describe('abrir o tutti de novo', () => {
  it('começa zerado: conversa nova e só a tela de entrada; a anterior fica no /history', async () => {
    const t = await setup()
    await t.session.run({ kind: 'send', text: 'crie soma.js' })
    await t.until(() => t.core.store.listRuns(t.session.conversationId).some(r => !r.parentRunId && r.status !== 'running'))
    const old = t.session.conversationId
    const s = await Session.open(t.core, t.cwd)
    expect(s.conversationId).not.toBe(old)
    expect(s.lines().map(l => l.text).join('\n')).not.toContain('crie soma.js')
    expect(s.historyView().map(h => h.title)).toContain('crie soma.js')
    await t.core.close()
  })
  it('abrir sem mandar nada não enche o /history de conversas vazias', async () => {
    const t = await setup()
    await Session.open(t.core, t.cwd)
    await Session.open(t.core, t.cwd)
    expect(t.core.store.listConversations(t.session.project.id)).toHaveLength(1)
    await t.core.close()
  })
  it('ao retomar, os avisos de posição na fila não voltam para a tela', async () => {
    const t = await setup()
    const conv = t.session.conversationId
    t.core.store.createRun({ id: 'q', conversationId: conv, agentId: 'bussola', prompt: 'p', startedAt: 1, hasCheckpoint: false })
    for (const position of [3, 2, 1, 0]) t.core.store.appendEvent('q', { type: 'queued', position })
    await t.session.run({ kind: 'new' })
    t.session.resume(t.session.historyView().find(h => h.title === 'p')!.index)
    expect(t.session.lines().filter(l => l.text.startsWith('Na fila'))).toHaveLength(0)
    await t.core.close()
  })
  it('ao vivo, a posição na fila atualiza a mesma linha', async () => {
    const t = await setup()
    t.core.store.createRun({ id: 'q', conversationId: t.session.conversationId, agentId: 'bussola', prompt: 'p', startedAt: 1, hasCheckpoint: false })
    for (const position of [3, 2, 1]) t.session.onEvent('q', { type: 'queued', position })
    expect(t.texts().filter(l => l.startsWith('Na fila'))).toEqual(['Na fila (posição 1).'])
    await t.core.close()
  })
})

describe('o que o time está fazendo agora', () => {
  it('mostra quem está trabalhando e no quê, e some quando o pedido acaba', async () => {
    const t = await setup()
    const p = t.core.store.createRun({ id: 'p', conversationId: t.session.conversationId, agentId: 'bussola', prompt: 'p', startedAt: 1, hasCheckpoint: false })
    t.session.onEvent(p.id, { type: 'team_started' })
    expect(t.session.activity()?.text).toBe('Bússola pensando no plano')
    const e = t.session.profile().esteira!
    t.session.onEvent(p.id, { type: 'child_started', runId: 'c', agentId: e.executor as never, task: 'faz' })
    expect(t.session.activity()?.text).toBe('Forja executando a tarefa')
    t.core.store.createRun({ id: 'c', conversationId: t.session.conversationId, agentId: e.executor as never, prompt: 'faz', startedAt: 2, hasCheckpoint: false, parentRunId: 'p' })
    t.session.onEvent('c', { type: 'tool', name: 'Edit', summary: 'Editando soma.js' })
    expect(t.session.activity()?.detail).toBe('Editando soma.js')
    t.session.onEvent(p.id, { type: 'child_started', runId: 'd', agentId: e.tester as never, task: 'testa' })
    expect(t.session.activity()?.text).toBe('Lupa testando')
    t.session.onEvent(p.id, { type: 'run_finished', status: 'done' })
    expect(t.session.activity()).toBeNull()
    await t.core.close()
  })
  it('pedido longo (colado) aparece resumido na conversa', async () => {
    const t = await setup()
    const long = Array.from({ length: 68 }, (_, i) => `linha ${i + 1}`).join('\n')
    await t.session.run({ kind: 'send', text: long })
    const shown = t.texts().filter(l => l.startsWith('› ') || /^ {2}linha \d+$/.test(l) || l.includes('mais 6'))
    expect(shown.join('\n')).toContain('… (mais 65 linhas)')
    expect(shown.join('\n')).not.toContain('linha 4')
    await t.core.close()
  })
})

describe('/mcp no terminal', () => {
  it('adiciona, lista com o estado e liga/desliga; MCP com segredo diz que precisa do app', async () => {
    const t = await setup()
    const fake = join(process.cwd(), 'tests/main/mcp/fixtures/fake-mcp.mjs')
    const r = await t.session.run({ kind: 'mcp', add: { nome: 'fake', command: process.execPath, args: [fake] } })
    expect(r.message).toContain('fake')
    expect(await t.session.run({ kind: 'mcp' })).toEqual({ panel: 'mcp' })
    const [row] = t.session.mcpView()
    expect(row).toMatchObject({ nome: 'fake', estado: 'ligado', modo: 'só leitura', leitura: 2, escrita: 1, precisaDoApp: false })
    t.session.toggleMcp(row.id)
    expect(t.session.mcpView()[0].estado).toBe('desligado')
    t.core.store.setSetting('mcps', [{ ...t.core.mcp.all()[0], secretNames: ['TOKEN'] }])
    expect(t.session.mcpView()[0].precisaDoApp).toBe(true)
    await t.core.close()
  }, 30000)
  it('"t" libera todas as ferramentas do MCP para o tester (e liga o MCP); de novo, desfaz', async () => {
    const t = await setup()
    const fake = join(process.cwd(), 'tests/main/mcp/fixtures/fake-mcp.mjs')
    await t.session.run({ kind: 'mcp', add: { nome: 'fake', command: process.execPath, args: [fake] } })
    const [row] = t.session.mcpView()
    t.session.toggleMcp(row.id)
    const tester = t.session.profile().esteira!.tester!
    expect(t.session.toggleTesterFree(row.id)).toContain('Lupa usa todas as ferramentas')
    expect(t.core.mcp.all()[0]).toMatchObject({ enabled: true, freeAgents: [tester] })
    expect(t.session.mcpView()[0].livre).toBe('Lupa usa tudo')
    t.session.toggleTesterFree(row.id)
    expect(t.core.mcp.all()[0].freeAgents).toEqual([])
    await t.core.close()
  }, 30000)
})

describe('revisão: importar MCP com segredo pelo terminal', () => {
  it('não cai: diz para importar pelo app', async () => {
    const t = await setup()
    const fake = join(process.cwd(), 'tests/main/mcp/fixtures/fake-mcp.mjs')
    const home = mkdtempSync(join(tmpdir(), 'h-'))
    writeFileSync(join(home, '.claude.json'), JSON.stringify({ mcpServers: { gh: { command: process.execPath, args: [fake], env: { GITHUB_TOKEN: 'x' } } } }))
    ;(t.core.mcp as unknown as { deps: { homeDir: string } }).deps.homeDir = home
    expect(await t.session.importMcp('gh')).toBe('gh tem segredo: importe pelo app (o terminal não lê o Keychain).')
    await t.core.close()
  }, 30000)
})

describe('checagem ao abrir e /doctor', () => {
  it('/doctor diz o que falta (pasta sem git)', async () => {
    const t = await setup({ git: false })
    const r = await t.session.run({ kind: 'doctor' })
    expect(r.message).toContain('Pasta sem git')
    await t.core.close()
  })
  it('ao abrir, a checagem aparece sozinha logo depois da tela de entrada', async () => {
    const t = await setup({ git: false })
    await t.until(() => t.texts().some(l => l.includes('Pasta sem git')))
    expect(t.texts().some(l => l.includes('Pasta sem git'))).toBe(true)
    await t.core.close()
  })
})

describe('conversa com o líder', () => {
  const finished = (t: Awaited<ReturnType<typeof setup>>, n: number) =>
    t.until(() => t.core.store.listRuns(t.session.conversationId).filter(r => !r.parentRunId && r.status !== 'running').length >= n)
  const answer: Lead = async function* () { yield { type: 'text', text: 'ok' }; yield { type: 'done' } }

  it('mensagem vai para o líder numa conversa contínua', async () => {
    const t = await setup({ lead: answer })
    await t.session.run({ kind: 'send', text: 'o que tem em a.txt?' })
    await finished(t, 1)
    await t.session.run({ kind: 'send', text: 'e agora?' })
    await finished(t, 2)
    const tops = t.core.store.listRuns(t.session.conversationId).filter(r => !r.parentRunId)
    const lider = t.session.profile().esteira!.cerebro
    expect(tops.map(r => r.agentId)).toEqual([lider, lider])
    expect(t.leadCalls()).toHaveLength(2)
    expect(t.session.header()).toContain('líder Bússola')
    await t.core.close()
  })

  it('continue depois de erro retoma a mesma conversa', async () => {
    let n = 0
    const t = await setup({ lead: async function* () {
      if (n++ === 0) { yield { type: 'error', message: 'quebrou' }; return }
      yield { type: 'text', text: 'retomei' }; yield { type: 'done' }
    } })
    await t.session.run({ kind: 'send', text: 'faz o card' })
    await finished(t, 1)
    expect(t.core.store.listRuns(t.session.conversationId)[0].status).toBe('error')
    await t.session.run({ kind: 'send', text: 'continue' })
    await finished(t, 2)
    expect(t.leadCalls()).toHaveLength(2)
    expect(t.leadCalls()[1].prompt).toContain('continue')
    expect(t.texts()).toContain('retomei')
    await t.core.close()
  })

  it('mensagem com o líder trabalhando entra na fila e vai uma vez, na ordem', async () => {
    let release!: () => void
    const gate = new Promise<void>(r => { release = r })
    const t = await setup({ lead: async function* (o) {
      if (o.prompt.endsWith('primeira')) await gate
      yield { type: 'text', text: `feito: ${o.prompt.split('\n').at(-1)}` }; yield { type: 'done' }
    } })
    await t.session.run({ kind: 'send', text: 'primeira' })
    await t.until(() => t.leadCalls().length === 1)
    await t.session.run({ kind: 'send', text: 'segunda' })
    await t.session.run({ kind: 'send', text: 'terceira' })
    expect(t.texts()).toEqual(expect.arrayContaining(['Na fila: segunda', 'Na fila: terceira']))
    expect(t.leadCalls()).toHaveLength(1)
    release()
    await finished(t, 3)
    await t.until(() => t.texts().includes('feito: terceira'))
    expect(t.leadCalls().map(c => c.prompt.split('\n').at(-1))).toEqual(['primeira', 'segunda', 'terceira'])
    await t.core.close()
  })

  it('Esc (parar) também esvazia a fila', async () => {
    const t = await setup({ lead: async function* (o) {
      await new Promise<void>(r => o.signal.addEventListener('abort', () => r(), { once: true }))
      yield { type: 'done' }
    } })
    await t.session.run({ kind: 'send', text: 'primeira' })
    await t.until(() => t.leadCalls().length === 1)
    await t.session.run({ kind: 'send', text: 'segunda' })
    expect((await t.session.run({ kind: 'stop' })).message).toContain('1 mensagem da fila')
    await finished(t, 1)
    await new Promise(r => setTimeout(r, 50))
    expect(t.leadCalls()).toHaveLength(1)
    await t.core.close()
  })

  it('líder sem limite cai na esteira, avisando', async () => {
    const t = await setup({ lead: answer })
    t.core.store.recordLimit({ tool: 'claude', window: 'seven_day', utilization: 100, resetsAt: Date.now() + 86_400_000, at: Date.now() })
    await t.session.run({ kind: 'send', text: 'crie soma' })
    await finished(t, 1)
    expect(t.texts().some(l => l.includes('Bússola indisponível (sem limite até') && l.endsWith('seguindo pela esteira'))).toBe(true)
    expect(t.leadCalls()).toHaveLength(0)
    const top = t.core.store.listRuns(t.session.conversationId).find(r => !r.parentRunId)!
    expect(t.core.store.listEvents(top.id).some(e => e.type === 'team_started')).toBe(true)
    await t.core.close()
  })

  it('líder que não é o Claude, mas está pronto, não aparece como indisponível: planeja pela esteira', async () => {
    const t = await setup({ lead: answer })
    const p = t.session.profile()
    const curinga = p.agents.find(a => a.nome === 'Curinga')!.id
    const { reserva: _, ...semReserva } = p.esteira!
    expect(t.core.profiles.save({ ...p, esteira: { ...semReserva, cerebro: curinga } })).toMatchObject({ ok: true })
    await t.session.run({ kind: 'send', text: 'o que temos de qas?' })
    await finished(t, 1)
    expect(t.texts()).toContain('Curinga planeja pela esteira, sem conversa contínua (por enquanto só o Claude conversa). Para trocar o líder: /config')
    expect(t.texts().some(l => l.includes('indisponível'))).toBe(false)
    expect(t.leadCalls()).toHaveLength(0)
    await t.core.close()
  })

  it('/config perfil explica que o terminal usa sempre o Trabalho', async () => {
    const t = await setup()
    expect((await t.session.run({ kind: 'config', key: 'perfil', value: 'Padrão' })).message).toBe('No terminal o time é sempre o Trabalho; perfis ficam no app.')
    expect(t.session.profileName()).toBe('Trabalho')
    await t.core.close()
  })
})
