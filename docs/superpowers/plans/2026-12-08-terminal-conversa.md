# Terminal em conversa (plano 1 de 2) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** No `tutti`, o Natan conversa com um líder (a Bússola) numa conversa contínua; o líder só lê e coordena, passa o trabalho ao time por uma ferramenta, escreve no Linear só com o OK dele, e o terminal nunca fica num beco sem saída.

**Architecture:** O líder é um pedido comum (`runs.start`) num modo novo, `lead`: no adaptador do Claude ele só pode ler (arquivos, comandos só de leitura, MCPs de leitura), escreve em MCP só com aprovação, e recebe a ferramenta do Tutti `passar_ao_time` (servida in-process, como a `perguntar_ao_time` de hoje). A ferramenta roda executor/tester/verificação como passos-filhos do pedido do líder (código extraído da esteira) e devolve o relatório ao líder. A sessão do Claude é retomada por conversa (já existe), então "continue" continua. Plano 2 (separado) traz a cadeia de reserva e as contas; aqui, se o líder não puder rodar, o terminal cai na esteira atual (que já troca o cérebro).

**Tech Stack:** TypeScript, Electron main sem Electron (`createCore`), Claude Agent SDK (`createSdkMcpServer`, `tool`), Ink 8, vitest, zod.

**Spec:** `docs/superpowers/specs/2026-12-08-terminal-conversa-design.md` (absorve `2026-11-30-contas-design.md`, que fica para o plano 2)

## Global Constraints
- O líder **não edita, não roda comando que muda algo, não escreve no Linear sem o OK** do Natan a cada vez — inclusive no modo automático.
- Escrever em MCP é a única escrita do líder; o time continua só lendo o Linear.
- Nada de API cobrada por uso no caminho padrão; segredos nunca em arquivo do projeto, log, banco em texto puro ou ambiente dos agentes.
- Mudança pequena e consulta não passam pelo tester; mudança passa (executor → tester → comando de verificação).
- Modo "pedir permissão": pede o OK só para mudança e mudança pequena; modo "só plano": o líder nunca passa mudança ao time.
- O terminal sempre usa o time; perfis saem do terminal (o app continua igual).
- Textos de tela em português, no tom dos atuais.
- Rodar testes com o PATH sem duplicatas: `CLEAN=$(echo "$PATH" | tr ':' '\n' | awk '!seen[$0]++' | paste -sd: -); export PATH=$CLEAN`; descartar `*.tsbuildinfo` antes de commitar (`git checkout -- '*.tsbuildinfo'`).

## Review Focus
1. Líder tenta `Edit`/`Write`/`Bash` que muda algo → negado com mensagem que o manda passar ao time; a conversa segue (teste na Task 3).
2. Mensagem enviada com o líder trabalhando → entra na fila, vai **uma vez** quando o pedido acaba, na ordem (teste na Task 5).
3. "continue" depois de um pedido que terminou com erro → mesma conversa, o líder retoma a própria sessão (teste na Task 5).
4. Modo só plano + pedido de mudança → a ferramenta recusa com texto que o líder repassa; nenhum passo-filho (teste na Task 2).
5. Líder escreve no Linear no modo automático → ainda pede aprovação (teste na Task 3).

---

### Task 1: Comando só de leitura

**Files:**
- Modify: `src/main/policy/commandPolicy.ts`
- Test: `tests/main/policy/commandPolicy.test.ts`

**Interfaces:**
- Produces: `export function isReadOnlyCommand(command: string, projectDir: string): boolean` — true só se **todo** segmento (`splitSegments`) é `READ_CMDS` (com `find` sem `FIND_WRITE_FLAGS`) ou `git` com subcomando em `GIT_READ` sem `GIT_DENY_FLAGS`, sem redirecionamento para arquivo (`>`, `>>`), e com caminhos dentro do projeto.

- [ ] **Step 1: Write the failing test** `describe('isReadOnlyCommand')`:
```ts
expect(isReadOnlyCommand('git log -5 && ls src', dir)).toBe(true)
expect(isReadOnlyCommand('grep -rn foo src | head', dir)).toBe(true)
expect(isReadOnlyCommand('npm test', dir)).toBe(false)          // roda código
expect(isReadOnlyCommand('echo x > a.txt', dir)).toBe(false)     // escreve
expect(isReadOnlyCommand('find . -delete', dir)).toBe(false)
expect(isReadOnlyCommand('cat /etc/hosts', dir)).toBe(false)     // fora do projeto
expect(isReadOnlyCommand('git commit -m x', dir)).toBe(false)
```
- [ ] **Step 2:** `npx vitest run tests/main/policy/commandPolicy.test.ts` → FAIL ("isReadOnlyCommand is not a function").
- [ ] **Step 3:** Implementar reaproveitando `splitSegments`, `tokenize`, `READ_CMDS`, `GIT_READ`, `GIT_DENY_FLAGS`, `FIND_WRITE_FLAGS`, `bashTouchesOutside`.
- [ ] **Step 4:** mesmo comando → PASS.
- [ ] **Step 5:** `git commit -m "feat(policy): isReadOnlyCommand para o líder"`

### Task 2: Passar ao time (delegação)

**Files:**
- Create: `src/main/team/delegation.ts`
- Modify: `src/main/team/esteira.ts` (passa a usar os passos extraídos), `src/main/team/teamService.ts`, `src/shared/team.ts`
- Test: `tests/main/team/delegation.test.ts` (setup copiado do `esteira.test.ts`: mesmo `PROFILE`, adaptadores falsos)

**Interfaces:**
- Produces (em `src/shared/team.ts`): `export type DelegationKind = 'mudanca' | 'pequena' | 'consulta'` e `export interface DelegationRequest { tipo: DelegationKind; tarefa: string; pronto?: string; comando?: string }`.
- Produces (em `delegation.ts`): `export function makeTeamSteps(ctx: TeamStepsCtx): { step(role: 'executor' | 'tester', prompt: string, label: string): Promise<{ text: string; last: string } | { stop: RunStatus }>; verify(comando: string | undefined): Promise<CheckResult | undefined> }` — o `step`/`verify` que hoje são closures em `runEsteira`, com `TeamStepsCtx = Pick<EsteiraCtx, 'parentId' | 'input' | 'profile' | 'signal' | 'active' | 'runs' | 'store' | 'say' | 'autonomy' | 'settle' | 'approve'>`. `runEsteira` passa a usá-los (comportamento igual; testes da esteira continuam verdes).
- Produces: `export async function runDelegation(ctx: TeamStepsCtx & { mode(): 'ask' | 'auto' | 'plan' }, req: DelegationRequest): Promise<string>` — texto que volta para o líder.
- Produces (em `TeamService`): `delegate(parentRunId: string, input: TeamStartInput, signal: AbortSignal, req: DelegationRequest): Promise<string>` — monta o ctx do perfil de esteira do projeto e chama `runDelegation`.

Regras de `runDelegation`:
- `plan` + tipo ≠ consulta → devolve `'Modo só plano: não passe mudança ao time. Mostre o plano ao Natan e espere ele trocar o modo.'` sem passo-filho.
- `ask` + tipo ≠ consulta → `ctx.approve({ toolName: 'Passar ao time', summary: req.tarefa.slice(0, 400), reason: 'ask_all' })`; negado → `'O Natan não aprovou passar isto ao time.'`.
- `consulta` e `pequena` → só executor (`executorPrompt({ tarefa, pronto: pronto ?? 'feito como pedido', consulta: tipo === 'consulta' })`); devolve `last` do executor.
- `mudanca` → executor, tester, `verify(comando)`; devolve as três partes: `Executor (<nome>): …`, `Tester (<nome>): …`, `Verificação: \`cmd\` passou|falhou (código N)` + saída final (últimas 1200).
- `stop` de um passo → devolve o motivo em texto (nunca lança).

- [ ] **Step 1: Write the failing tests** `describe('passar ao time')`:
  - `'consulta: só o executor, e a resposta dele volta'` → `childAgents` = `['tf']`, retorno = `'Fiz soma.js.'`.
  - `'mudança: executor, tester e verificação, tudo no relatório'` → `['tf','tl']`; retorno contém `'Executor (Forja)'`, `'Tester (Lupa)'`, `'Verificação:'`.
  - `'só plano recusa mudança sem chamar ninguém'` (Review Focus 4) → `childAgents` = `[]`, retorno começa com `'Modo só plano'`.
  - `'pedir permissão: negado não chama ninguém'` → approve falso, `[]`, retorno `'O Natan não aprovou passar isto ao time.'`.
  - `'executor indisponível cai na reserva'` → `ready` falso para codex: `['tc']`.
- [ ] **Step 2:** `npx vitest run tests/main/team/delegation.test.ts` → FAIL (módulo não existe).
- [ ] **Step 3:** Implementar `delegation.ts`; trocar as closures de `runEsteira` por `makeTeamSteps`; `TeamService.delegate`.
- [ ] **Step 4:** `npx vitest run tests/main/team` → PASS (delegação nova + esteira como antes).
- [ ] **Step 5:** `git commit -m "feat(time): passar ao time como ferramenta (mudança, pequena, consulta)"`

### Task 3: Modo líder no Claude

**Files:**
- Modify: `src/main/team/agentCalls.ts`, `src/main/adapters/types.ts`, `src/main/adapters/claude.ts`, `src/main/team/prompts.ts`
- Test: `tests/main/adapters/claude.test.ts`, `tests/main/team/parse.test.ts` (texto do líder)

**Interfaces:**
- Consumes: `isReadOnlyCommand` (Task 1); `DelegationRequest` (Task 2).
- Produces: `export type Delegate = (req: DelegationRequest) => Promise<string>`; `export const DELEGATE_TOOL = 'mcp__tutti__passar_ao_time'`; `export function makeTuttiServer(o: { askAgent?: AskAgent; consultable?: AgentDef[]; delegate?: Delegate })` (substitui `makeAgentCallTool`, mesmo servidor `tutti` com uma ou as duas ferramentas). Schema zod da `passar_ao_time`: `{ tipo: z.enum(['mudanca','pequena','consulta']), tarefa: z.string().min(1), pronto: z.string().optional(), comando: z.string().optional() }`.
- Produces: `AdapterRunOptions.mode?: 'work' | 'consult' | 'lead'` e `AdapterRunOptions.delegate?: Delegate`.
- Produces: `export function leadInstructions(nome: string): string` em `prompts.ts` — o papel (só lê e coordena; para editar, rodar comando ou testar usa `passar_ao_time` com o tipo certo; descreve o que fazer, sem nomes de ferramentas suas; escrever no Linear: prepara o texto e usa a ferramenta do Linear, que pede o OK do Natan; ao receber o relatório, confere e responde; no máximo 2 rodadas de mudança por pedido antes de perguntar ao Natan).

`makeCanUseTool` com `mode === 'lead'` (antes das regras de hoje):
- `DELEGATE_TOOL`, `AGENT_CALL_TOOL`, `ToolSearch` → allow.
- MCP: leitura → allow; escrita → `requestApproval({ …, reason: 'mcp' })` em qualquer autonomia (Review Focus 5); resto → deny.
- `READ_TOOLS` dentro do projeto (`classifyToolCall === 'allow'`) → allow; `Bash` com `isReadOnlyCommand` → allow; `AskUserQuestion` → como hoje.
- Qualquer outra → `deny` com `'O líder só lê. Para mudar arquivo, rodar comando ou testar, use passar_ao_time.'`
- `buildClaudeOptions` com `mode === 'lead'`: `mcpServers.tutti = makeTuttiServer({ askAgent, consultable, delegate })`, MCPs instalados incluídos, sem sandbox, `systemPrompt.append` inclui `leadInstructions(agent.nome)`.

- [ ] **Step 1: Write the failing tests** em `describe('modo líder')`:
  - `'lê arquivo do projeto e roda git log'` → allow para `Read` e `Bash {command:'git log -3'}`.
  - `'não edita nem roda npm test: manda passar ao time'` (Review Focus 1) → deny, `message` contém `'passar_ao_time'`.
  - `'escrita no Linear pede o OK mesmo no automático'` → com `autonomy: () => 'autonomous'` e um MCP `linear` com `save_comment` de escrita, `requestApproval` é chamado; negado → deny.
  - `'a ferramenta passar_ao_time está no servidor tutti'` → `buildClaudeOptions({...mode:'lead', delegate})` tem `mcpServers.tutti`.
  - Em `parse.test.ts`: `leadInstructions('Bússola')` contém `'passar_ao_time'` e `'OK do Natan'`.
- [ ] **Step 2:** `npx vitest run tests/main/adapters/claude.test.ts tests/main/team/parse.test.ts` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** mesmo comando → PASS.
- [ ] **Step 5:** `git commit -m "feat(claude): modo líder — só lê, delega ao time, escrita em MCP só com OK"`

### Task 4: Pedido do líder no núcleo

**Files:**
- Modify: `src/shared/models.ts` (`StartRunInput.mode` aceita `'lead'`), `src/main/runs/runService.ts`, `src/main/core.ts`
- Test: `tests/main/runs/runService.test.ts`

**Interfaces:**
- Consumes: `Delegate` (Task 3), `TeamService.delegate` (Task 2).
- Produces: dependência `RunServiceDeps.delegateFor?(runId: string, input: StartRunInput, signal: AbortSignal): Delegate`; em `execute`, com `input.mode === 'lead'`, passa `delegate: deps.delegateFor(runId, input, signal)` e `mode: 'lead'` ao adaptador; o MCP do líder é o de trabalho (`mcpMode = 'work'`). `core.ts` liga `delegateFor` a `team.delegate(runId, { projectPath, conversationId, prompt, profileId }, signal, req)` com o perfil de esteira do terminal (Trabalho).

- [ ] **Step 1: Write the failing test** `'pedido do líder recebe a ferramenta de passar ao time e os passos viram filhos'`: adaptador falso que, no modo `lead`, chama `opts.delegate({ tipo: 'consulta', tarefa: 'liste' })` e devolve o texto; `delegateFor` de teste conta as chamadas; espera `opts.mode === 'lead'`, 1 chamada, e o texto devolvido aparece como evento `text` do pedido.
- [ ] **Step 2:** `npx vitest run tests/main/runs/runService.test.ts -t "líder"` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** → PASS; depois `npx vitest run tests/main` → PASS.
- [ ] **Step 5:** `git commit -m "feat(runs): pedido do líder com passar ao time"`

### Task 5: Terminal conversa com o líder

**Files:**
- Modify: `src/cli/session.ts`, `src/cli/App.tsx`, `src/cli/commands.ts`, `src/cli/placar.ts`
- Test: `tests/cli/session.test.ts`, `tests/cli/app.test.tsx`

**Interfaces:**
- Consumes: `runs.start({ …, mode: 'lead' })` (Task 4); `brainOut` de `esteira.ts`.
- Produces (Session): `send(text)` passa a: (a) se houver pedido do líder rodando → enfileirar e mostrar `Na fila: <primeira linha>` em cinza; (b) senão `runs.start({ projectPath, conversationId, agentId: líder, prompt: text, mode: 'lead' })`; (c) se o líder estiver sem limite (`brainOut`) ou indisponível (`TOOL_UNAVAILABLE`) → esteira atual (`team.start`) com uma linha cinza `<líder> indisponível (<motivo>) — seguindo pela esteira`. Ao `run_finished` do pedido de topo, manda o próximo da fila.
- Produces: `Session.profile()` sempre devolve o perfil de esteira "Trabalho" (o primeiro com esteira, se não houver "Trabalho"); não lê nem grava `profile:<projeto>`.
- `/config`: sem a linha `perfil`; a linha `cerebro` passa a se chamar `Líder` (`hint`: `Conversa com você e coordena o time`). `/config perfil …` responde `'No terminal o time é sempre o Trabalho; perfis ficam no app.'`.
- Placar: o cabeçalho vira `Tutti · <projeto> · líder <nome>`.
- Andamento (`track`): pedido do líder começando → `<líder> pensando`; `child_started` como hoje.

- [ ] **Step 1: Write the failing tests** (session.test):
  - `'mensagem vai para o líder numa conversa contínua'` → duas mensagens na mesma conversa usam `mode: 'lead'` e o mesmo `conversationId`.
  - `'continue depois de erro retoma a mesma conversa'` (Review Focus 3) → primeiro pedido termina `error`, "continue" abre outro pedido de líder no mesmo `conversationId`.
  - `'mensagem com o líder trabalhando entra na fila e vai uma vez, na ordem'` (Review Focus 2) → duas mensagens durante o pedido: linhas `Na fila: …`; ao terminar, saem uma de cada vez, nessa ordem.
  - `'líder sem limite cai na esteira, avisando'` → `recordLimit` do Claude a 100% → linha com `'seguindo pela esteira'` e um `team_started`.
  - `'/config sem perfil; cérebro vira Líder'` → `configView()` sem `perfil`; contém `{ label: 'Líder' }`.
  - (app.test) `'cabeçalho mostra o líder'` → frame contém `'líder Bússola'`.
- [ ] **Step 2:** `npx vitest run tests/cli` → os novos FAIL.
- [ ] **Step 3:** Implementar; ajustar testes antigos que dependiam de `perfil` na config ou de `send` iniciar a esteira (passam a esperar o líder).
- [ ] **Step 4:** `npx vitest run tests/cli` → PASS.
- [ ] **Step 5:** `git commit -m "feat(terminal): conversa com o líder, fila de mensagens e sem perfis"`

### Task 6: Aviso de versão nova instalada

**Files:**
- Create: `src/cli/version.ts`
- Modify: `src/cli/index.tsx`
- Test: `tests/cli/version.test.ts`

**Interfaces:**
- Produces: `export function staleVersionNotice(running: string, installed: string | null): string | null` → `'Versão nova instalada (v<installed>) — feche e abra o tutti.'` quando `installed` é maior (comparação numérica por partes, `0.8.10 > 0.8.9`); senão `null`. `export function readInstalledVersion(cliFile: string): string | null` → lê `version` do `package.json` dois níveis acima de `out/main/cli.js`; erro → `null`.
- `index.tsx`: ao abrir e a cada 1 h, `session.say(aviso, 'yellow')` uma vez por versão.

- [ ] **Step 1: Write the failing test**:
```ts
expect(staleVersionNotice('0.8.9', '0.8.10')).toBe('Versão nova instalada (v0.8.10) — feche e abra o tutti.')
expect(staleVersionNotice('0.8.10', '0.8.10')).toBeNull()
expect(staleVersionNotice('0.8.10', null)).toBeNull()
expect(staleVersionNotice('0.9.0', '0.8.12')).toBeNull()
```
- [ ] **Step 2:** `npx vitest run tests/cli/version.test.ts` → FAIL.
- [ ] **Step 3:** Implementar e ligar no `index.tsx`.
- [ ] **Step 4:** → PASS; `npm run typecheck`, `npx vitest run`, `npm run build` → tudo verde.
- [ ] **Step 5:** `git commit -m "feat(terminal): avisa quando há versão nova instalada"`

### Task 7: Prova real no terminal

**Files:** nenhum de produto (scripts só no scratchpad).

- [ ] **Step 1:** Com OK do Natan (gasta pedidos do plano), rodar o `out/main/cli.js` num pty numa pasta de demo com git: mandar "o que tem em soma.js?" (o líder lê e responde sem passar ao time), depois "crie um teste para soma" (passa `mudanca` ao time: Forja, Lupa, verificação), depois "continue" (mesma conversa).
- [ ] **Step 2:** Conferir na tela: líder no cabeçalho, linhas cinza do time, resposta com ●, nenhuma mensagem perdida.
- [ ] **Step 3:** Atualizar o README (seção do terminal: conversa com o líder, tipos de passagem ao time, Linear só com OK) e commitar `docs: terminal em conversa`.
