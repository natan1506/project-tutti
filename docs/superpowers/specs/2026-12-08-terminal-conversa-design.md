# Terminal em conversa, com líder e cadeia de reserva — desenho

Data: 2026-12-08. Conversa com o Natan. Substitui a parte "esteira a cada mensagem" do terminal e absorve o desenho de
contas (`2026-11-30-contas-design.md`) como parte da cadeia de reserva.

## 1. Por que

O Natan usa o `tutti` todo dia no trabalho (cards do Linear da dokz, desenvolvimento e QA) e ele está "todo bugado,
travado, engessado". Na captura de 2026-12-08 (v0.7.1, aberto havia 95 h):
- Cada mensagem vira um pedido novo da esteira: "continue", "esta", "segue" não continuam nada.
- Becos sem saída: Claude sem limite → "o time parou"; perfil sem esteira → manda usar `/config`; Radar sem login → erro.
  Nada segue sozinho.
- O `/config` trocou o perfil do projeto para "Padrão" e daí tudo foi para o Radar (não logado), sem ele entender.

O motivo de o Tutti existir continua o mesmo: o Claude é o cérebro e os outros executam, para o limite do Claude durar
a semana; quando uma IA acaba, as outras seguem.

### Sucesso
- Ele conversa como no Claude Code: manda o card, responde perguntas, diz "continue" e o trabalho continua de onde parou.
- Nunca fica parado enquanto houver alguém disponível: conta da empresa → conta pessoal → Codex → opencode.
- Sempre dá para ver quem está fazendo o quê e por quê ("Bússola sem limite até dom 22h59 — seguindo com a Forja").
- O Claude gasta pouco: só pensa, lê e revisa; editar, rodar comandos e mexer no Linear é com o time.

### Antiobjetivos
- Mensagem que não faz nada (o "não avança").
- Erro que para tudo quando havia alternativa.
- Configuração escondida mudando o comportamento sem ele saber.
- O Claude (líder) editar arquivo ou rodar comando: isso é o time.

## 2. Abordagens (escolhida: B)
- **A. Remendar a esteira atual**: tirar cada beco, "continue" refaz o último pedido. Rápido, mas continua rígido.
- **B. Conversa primeiro (escolhida pelo Natan)**: um líder único conversa com ele numa conversa contínua e usa o time
  como ferramenta. Inspirada no Claude Code e no OpenBot (openbot.run: o agente mantém a própria conversa ao trocar de
  provedor; quando o plano acaba, passa para um modelo reserva).
- **C. Refazer o terminal em outra tecnologia**: sem ganho; o problema é o desenho, não o Ink.

## 3. O que é

### 3.1 O líder
- Você sempre fala com **um líder**, por padrão a **Bússola** (Claude). A conversa é contínua: o líder lembra de tudo
  o que foi dito e feito nela (inclusive o que o time fez).
- **O líder só conversa e coordena** (decisão do Natan): pode **ler** (arquivos do projeto, card do Linear e outros MCPs
  só de leitura) e responder; **não edita, não roda comando, não escreve no Linear**.
- Para trabalho, o líder usa a ferramenta **"passar para o time"**, escolhendo o tipo:
  - **mudança**: plano → executor → tester → comando de verificação → revisão do líder (a esteira de hoje, até 2 voltas);
  - **mudança pequena**: só o executor, sem plano formal nem tester (ex.: ajuste de uma linha);
  - **consulta**: o executor busca e responde (ex.: listar cards de uma coluna).
  O resultado volta para o líder, que responde ao Natan na conversa.
- **Escrever no Linear (e em outros MCPs) é com o líder, com o OK do Natan a cada vez** (decisão do Natan): o líder
  prepara o comentário ou a mudança de coluna, mostra o texto exato e só envia se ele aprovar — inclusive no modo
  automático. É a única escrita que o líder faz; o time continua só lendo o Linear.
- O líder pergunta quando falta informação (pergunta normal na conversa, ou a caixa de escolha que já existe).

### 3.2 Cadeia de reserva (por papel)
Cada papel tem uma lista em ordem; o Tutti usa o primeiro que está **logado, pronto e com limite**:
- **Líder**: Claude (conta da máquina) → Claude (outras contas, em ordem) → Codex → opencode.
- **Executor**: Forja/Codex (contas em ordem) → Curinga/opencode.
- **Tester**: Lupa/Codex (contas em ordem) → Curinga/opencode.

Ao pular alguém, uma linha cinza diz por quê. Só para quando a cadeia inteira acabou, dizendo quando volta o primeiro.
Trocar o líder de provedor **não perde a conversa**: o histórico é do Tutti; a sessão do provedor é só um atalho
(como no OpenBot). O novo líder recebe o resumo da conversa e segue.

**Contas** (do desenho de 2026-11-30, que entra aqui): várias contas do Claude e do Codex, cada uma com sua pasta de
login (`CLAUDE_CONFIG_DIR` / `CODEX_HOME`, testado: uma não apaga a outra), login uma vez pelo `/contas`, uso por conta
no placar, e atalhos para as configurações pessoais (CLAUDE.md, skills, config do Codex).

### 3.3 Sem becos sem saída
- Toda falha tem próximo passo: o próximo da cadeia, ou uma pergunta clara ("Ninguém pode testar agora. Sigo sem teste
  ou espero?").
- "continue", "segue", "pode" e parecidos são mensagens normais para o líder, que retoma o que estava fazendo (inclusive
  um pedido que parou com erro).
- Mensagem digitada enquanto o time trabalha entra na conversa assim que o líder termina o passo atual (aparece como
  "na fila" na tela). Esc continua cancelando.

### 3.4 Sem configuração escondida
- O terminal sempre usa o time. **Perfis saem do terminal** (continuam no app). O `/config` mostra e muda só os
  papéis e a cadeia de reserva, e o cabeçalho sempre mostra quem é o líder agora.
- O modo (Shift+Tab) continua: **pedir permissão** (o líder pede o OK antes de passar uma mudança ao time),
  **automático**, **só plano** (o líder nunca passa mudança ao time).

### 3.5 Versão
- Ao abrir e a cada hora, se a versão instalada no disco for mais nova que a que está rodando, uma linha avisa
  "Versão nova instalada — feche e abra o tutti" (o caso da aba de 95 h com a v0.7.1).

## 4. Restrições
- Nada de API cobrada por uso no caminho padrão.
- Segredos nunca em arquivo do projeto, log, banco em texto puro ou ambiente dos agentes; o Tutti não lê token de conta.
- O líder recebe "passar para o time" como ferramenta do próprio Tutti, como a de consultar agente que o Claude já
  recebe hoje. Para o líder reserva (Codex/opencode), a mesma ferramenta precisa chegar por um MCP local do Tutti
  (servidor só em localhost, com segredo por sessão).
- App e terminal usam o mesmo banco e a mesma trava de projeto; o app continua funcionando como hoje.

## 5. Decisões minhas (conferir)
- O líder padrão é a Bússola; dá para trocar no `/config`.
- Mudança pequena e consulta não passam pelo tester (custo); mudança passa.
- O "pedir permissão" pede o OK só para **mudança** e **mudança pequena**; consulta e leitura seguem sem pedir.
- A cadeia do líder pula o Antigravity (não escreve nem recebe MCP, testado).
- O `/history` continua; cada conversa é uma linha.
- "Ler" inclui comandos de terminal só de leitura (`git log`, `ls`, `grep`…), pelo mesmo classificador de comandos que já
  existe; qualquer comando que muda algo é negado ao líder.

## 6. Fora deste projeto (próximos, em ordem)
1. Tirar o escritório 3D do app.
2. App mais amigável, com criação de agentes no estilo do OpenBot.
3. Celular (app que conversa com o Tutti do computador).
4. Avisos ("terminou", "precisa de você"), worktree por tarefa, automações.

## 7. Fica com o construtor
- Como o líder resume a conversa para o reserva; formato da fila de mensagens.
- Como guardar contas e cadeia; migração da tabela de limites por conta.
- Texto exato das linhas de aviso.
