# Contas com troca automática — desenho

Data: 2026-11-30. Conversa com o Natan; ideia tirada do Orca (orca.dev), que troca contas do Claude e do Codex sem relogar.

## 1. Por que

O Natan tem mais de uma conta (a da empresa e a pessoal) e hoje troca na mão (`/login`), o que apaga o login anterior.
Quando uma acaba, o time para ou ele perde tempo trocando. O Tutti deve conhecer as contas e **trocar sozinho**: conta
no limite → a próxima da lista; só quando **todas** as contas de uma ferramenta acabarem é que outro agente assume
(o que já existe desde a v0.8.11).

### Sucesso
- Ele entra em cada conta **uma vez**; depois disso nunca mais faz login para trocar.
- Conta da empresa no limite: o próximo pedido já vai pela pessoal, com um aviso na tela. Nada para.
- O placar mostra qual conta cada agente está usando e o uso de cada conta.
- O `claude` e o `codex` que ele usa fora do Tutti continuam iguais (mesmo login de sempre).

### Antiobjetivos
- O Tutti ler, copiar ou guardar token/senha de alguma conta.
- Trocar de conta no meio de um passo que está rodando (o passo termina na conta em que começou).
- Um login apagar o outro.

## 2. Como funciona (verificado em 2026-11-30)

Claude Code e Codex aceitam uma **pasta de login própria** por variável de ambiente:
- Claude: `CLAUDE_CONFIG_DIR=<pasta>` — com pasta vazia, `claude auth status` diz `loggedIn: false`; o login da máquina
  continua intacto. `claude auth login` abre o navegador para entrar.
- Codex: `CODEX_HOME=<pasta>` — com pasta vazia, `codex login status` diz "Not logged in". `codex login` abre o navegador.

Cada conta extra é uma pasta em `<dados do Tutti>/accounts/<id>/` (0700). O login fica onde a própria ferramenta guarda
(Keychain / `auth.json` da pasta); o Tutti só escolhe a pasta.

## 3. O que é

- **Lista de contas por ferramenta** (Claude e Codex), em ordem de preferência. A primeira é sempre **"Esta máquina"**
  (o login de sempre, sem pasta). O Natan dá um nome a cada uma (ex.: "empresa", "pessoal") e muda a ordem.
- **Adicionar**: no terminal, `/contas` → `a` → nome → o Tutti cria a pasta e abre o login no navegador. Depois mostra
  "pessoal: entrou como fulano@…" (de `auth status`).
- **Escolha automática** a cada passo que começa (cérebro, executor, tester, consulta): a primeira conta da ferramenta
  que está logada e **não** está no limite. A conta vai no ambiente do processo do agente.
- **Aviso** quando a escolha pula uma conta: "Claude empresa no limite até seg 9h — seguindo com pessoal".
- **Cérebro**: o rodízio de agente (v0.8.11) só acontece quando **todas** as contas do Claude estão no limite.
- **Uso por conta**: os limites passam a ser guardados por (ferramenta, conta, janela). O uso do Claude é lido de cada
  conta (o leitor atual com a pasta da conta); o do Codex vem dos eventos do próprio pedido, marcados com a conta.
- **Placar**: mostra a conta ao lado da IA quando não é "Esta máquina" (ex.: `Bússola · pessoal 12%`). O painel
  `/usage` lista cada conta.

## 4. Decisões minhas (conferir)
- **Terminal primeiro**; a tela de contas no app fica para depois (o app já usa o mesmo banco, então as contas valem
  nos dois; só falta a tela).
- **Mesmo jeito em todas as contas**: na pasta de cada conta, o Tutti cria atalhos (symlink) para as configurações
  pessoais da conta da máquina — Claude: `CLAUDE.md`, `settings.json`, `skills/`; Codex: `config.toml`, `AGENTS.md`. Assim
  um agente se comporta igual em qualquer conta. O login (credenciais) nunca é atalho.
- **Sessão retomada** é por conta: o Claude guarda a conversa na pasta da conta, então mudar de conta começa conversa
  nova com aquele agente (o contexto compartilhado do Tutti continua indo no pedido). A conta entra na assinatura do
  agente para o Tutti nem tentar retomar.
- Conta que não está logada é pulada, com aviso uma vez por sessão.
- Antigravity, opencode e chaves de API ficam fora (sem login por conta nesses).

## 5. Restrições
- `CODEX_HOME` hoje é bloqueado no ambiente herdado (segurança); o Tutti passa a definir esse valor só quando escolhe
  uma conta extra — nunca herda de fora.
- O leitor de uso do Claude é uma API experimental do SDK; se falhar numa conta, aquela conta fica "uso desconhecido" e
  continua elegível (como hoje).

## 6. Fica com o construtor
- Formato exato de como guardar a lista e a migração da tabela de limites.
- Layout do painel `/contas` (seguir o `/mcp`).
