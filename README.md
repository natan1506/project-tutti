<p align="center">
  <img src="build/icon.png" alt="Tutti" width="96" />
</p>

<h1 align="center">Tutti</h1>

<p align="center">
  Um time de agentes de IA trabalhando junto no seu projeto, num app de desktop para macOS e no terminal.<br />
  Claude Code, Codex, Antigravity e opencode lado a lado, cada um com o seu papel e o seu mascote 3D.
</p>

---

## Sumário

- [O que é](#o-que-é)
- [Tutti no terminal](#tutti-no-terminal)
- [O time padrão](#o-time-padrão)
- [Como um pedido funciona](#como-um-pedido-funciona)
- [Perfis: monte o seu time](#perfis-monte-o-seu-time)
- [Skills criadas no Tutti](#skills-criadas-no-tutti)
- [MCPs](#mcps)
- [Uso e limites das assinaturas](#uso-e-limites-das-assinaturas)
- [Segurança e privacidade](#segurança-e-privacidade)
- [Instalação](#instalação)
- [Desenvolvimento](#desenvolvimento)
- [Release](#release)
- [Arquitetura](#arquitetura)
- [Documentação de design](#documentação-de-design)
- [Limitações conhecidas](#limitações-conhecidas)

## O que é

<p align="center">
  <img src="docs/img/app-palco.png" alt="O app com o projeto aberto: os mascotes do time no palco, a conversa de uma esteira e o diff dos arquivos alterados" width="900" />
</p>

Quem programa com IA costuma alternar entre várias ferramentas: o Claude Code para uma coisa, o Codex para revisar, o Gemini para pesquisar, um modelo gratuito para o resto. O Tutti junta todas num lugar só:

- **Um palco 3D** com um mascote por agente, com o estado de cada um ao vivo (disponível, trabalhando, concluído, travado).
- **Pedido direto** a um agente, ou **pedido ao Time**: um coordenador faz a triagem, escolhe quem trabalha, monta um plano quando o pedido é grande e consolida o resultado.
- **Cada pedido tem ponto de restauração**: você vê o diff do que mudou e pode desfazer tudo ou só alguns arquivos.
- **Comandos fora do projeto pedem aprovação**: ler e editar dentro da pasta é livre; o resto passa por você.
- **Conversa contínua**: cada agente retoma a própria sessão e recebe o que os outros já disseram na conversa.
- **Painel de uso** com o quanto falta de cada assinatura, aviso perto do limite e opção de passar o trabalho para outro agente.
- **Perfis**: monte times do zero, com agentes por CLI (assinatura) ou por API (chave de provedor).
- **Skills**: descreva o que quer e um agente escreve, testa e ajusta a skill; depois você escolhe quais agentes a usam.

O app roda as CLIs oficiais que você já tem instaladas e logadas. Ele não guarda nem repassa sua senha de nenhuma delas.

<p align="center">
  <img src="docs/img/app-escritorio.png" alt="A vista Escritório: cada agente na sua mesa, com o estado ao vivo" width="900" />
</p>

## Tutti no terminal

<p align="center">
  <img src="docs/img/terminal-entrada.png" alt="Tela de entrada do tutti no terminal: o ícone do app, o placar de uso no topo e o time da esteira" width="900" />
</p>

O comando `tutti` abre o mesmo time dentro do terminal, no repositório em que você está. Ele usa o mesmo banco do app: conversas, perfis, agentes e uso aparecem nos dois lados.

A ideia é **dividir o trabalho para o limite do Claude durar a semana**. O Claude pensa e revisa; o Codex e o opencode fazem o trabalho pesado com os limites deles.

### Conversa com o líder

No terminal você conversa com **um líder**, a **Bússola (Claude)**, numa conversa contínua, como no Claude Code: manda o card, responde perguntas e diz "continue" para ela retomar de onde parou (inclusive um pedido que parou com erro). O terminal sempre usa o time do perfil **Trabalho**; os outros perfis ficam no app.

- **O líder só lê:** arquivos do projeto, comandos de leitura (`git log`, `ls`, `grep`…) e os MCPs em modo leitura (como o card do Linear). Ele não edita arquivo nem roda comando que muda algo.
- **Para trabalhar, passa ao time**, escolhendo o tipo:
  - **mudança:** Forja implementa, Lupa confere, o Tutti roda o comando de verificação e o líder revisa o relatório;
  - **mudança pequena:** só a Forja, para ajustes curtos;
  - **consulta:** a Forja busca e responde (ex.: listar os cards de uma coluna), sem mudar nada.
- **Escrever no Linear** (comentário, mudar coluna) é só do líder e **sempre com o seu OK**, inclusive no modo automático: ele mostra o texto exato antes de enviar. O time só lê o Linear.
- **Mensagem enviada com o time trabalhando** entra na fila (`Na fila: …`) e vai quando o passo atual termina, na ordem.
- **Modos (Shift+Tab):** *pedir permissão* (o líder pede o seu OK antes de passar uma mudança ao time), *automático* e *só plano* (o líder nunca passa mudança ao time).
- **Líder sem limite ou fora do ar:** o pedido segue pela esteira (abaixo), e uma linha cinza diz por quê.
- **Versão nova instalada** com o terminal aberto: uma linha avisa para fechar e abrir o `tutti`.

### A esteira

Quando o líder não pode conversar (sem limite ou fora do ar), cada pedido segue este caminho:

1. **Bússola (Claude), cérebro:** lê o pedido e escreve exatamente o que fazer, com um critério de pronto que dá para conferir.
2. **Você aprova o plano** (nos níveis de autonomia que pedem aprovação; no "sozinho", segue direto).
3. **Forja (Codex), executor:** implementa e roda os testes do que mexeu.
4. **Lupa (Codex), tester:** confere contra o critério de pronto, roda os testes e relata, sem corrigir código.
5. **Bússola revisa:** pronto, ou devolve ao Forja com o que falta (no máximo 2 voltas; passou disso, para e te diz o que falta).

**Curinga (opencode)** é a reserva: se o executor ou o tester estiver fora do ar, sem login ou sem limite, ele assume e o terminal avisa numa linha amarela com o motivo. Se o cérebro ficar sem limite, o time para e diz quando volta.

<p align="center">
  <img src="docs/img/terminal-esteira.png" alt="Uma esteira completa no terminal: plano do Claude, Forja implementando, Lupa testando e a revisão marcando pronto" width="900" />
</p>

Na esteira, o Codex escreve **só dentro da pasta do projeto e sem internet** (cerca do próprio Codex). Fora dela continua só-leitura. O Antigravity fica de fora da esteira: num teste, ele escreveu fora da pasta mesmo com a regra que deveria impedir.

### A tela

- **Placar no topo**, sempre visível: cada agente da esteira com a barra de uso e o percentual (verde até 60%, amarelo até 85%, vermelho acima; `~` quando é estimativa, `—` sem dado, `esgotado · seg` quando acabou). Em janela estreita as barras encurtam para caber numa linha.
- **Cada etapa ao vivo, em blocos separados:** o pedido, o plano, quem está trabalhando, os comandos que ele roda, a revisão e o diff.
- **Aprovação do plano** numa caixa: `1. Aprovar` / `2. Recusar`, escolhendo com ↑↓ e Enter (ou `s`/`n`).

**Comandos, como no Claude Code:** digite `/` e aparece a lista de comandos com o que cada um faz. Ela filtra enquanto você digita; ↑↓ escolhe, Enter roda, Tab completa, Esc limpa.

<p align="center">
  <img src="docs/img/terminal-menu.png" alt="O menu de comandos aberto ao digitar /, com a descrição de cada comando" width="760" />
</p>

`/config`, `/agents`, `/history`, `/usage` e `/help` abrem **painéis navegáveis**. No `/config`, cada linha mostra o valor atual e para que serve; Enter abre as opções, ↑↓ escolhe, Enter salva e Esc volta.

<p align="center">
  <img src="docs/img/terminal-config.png" alt="O painel /config com perfil, papéis da esteira, autonomia e voltas, cada um com a explicação" width="760" />
  <img src="docs/img/terminal-escolha.png" alt="Escolhendo o executor no /config: a lista de agentes com a IA de cada um e o atual marcado" width="760" />
</p>

| Comando | O que faz |
|---|---|
| `/config` | Escolher quem é líder, executor, tester e reserva; autonomia e voltas (também direto: `/config executor Curinga`) |
| `/agents` | O time do perfil: IA, modelo, papel e uso de cada um |
| `/mcp` | MCPs instalados: ligar/desligar, importar do Claude Code (`i`) e `/mcp add nome comando…` |
| `/usage` | Quanto cada agente gastou nesta conversa e quando cada limite volta |
| `/history` | Escolher e retomar uma conversa do projeto, inclusive as do app |
| `/new` | Conversa nova |
| `/clear` | Limpa a tela e começa uma conversa nova (digitar só `clear` também funciona) |
| `/undo` | Desfaz o último pedido (precisa de git) |
| `/stop` | Para o time na hora |
| `/help` | Comandos e atalhos de teclado |
| `/exit` | Fecha (`exit`, `sair` e Ctrl+C também) |

### Como abrir

Instalado pelo `.dmg`, o app cria o comando em `~/.local/bin/tutti` na primeira vez que abre. Se essa pasta não estiver no seu `PATH`:

```bash
echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc
```

Pelo código: `npm run tutti` dentro do projeto do Tutti abre o terminal na pasta atual.

O `tutti` roda com o Node do próprio app (não precisa de outro Node). As contas do Claude você troca na mão, no Claude Code; o placar passa a mostrar a conta nova sozinho. Agentes por API paga não rodam no terminal.

## O time padrão

| Agente | Papel | Ferramenta | Modelo | Escreve? |
|---|---|---|---|---|
| **Bússola** | Coordena: triagem, plano, escolha de quem faz | Claude Code | Opus | sim |
| **Forja** | Back-end, APIs, banco, testes | Claude Code | Sonnet | sim |
| **Pincel** | Front-end, UI, acessibilidade | Claude Code | Sonnet | sim |
| **Radar** | Pesquisa em documentação e referências | Antigravity (`agy`) | padrão da CLI | só lê |
| **Lupa** | Code review, entra no fim | Codex | padrão da CLI | só lê |
| **Curinga** | Tarefas gerais e modelos alternativos | opencode | `opencode/big-pickle` (gratuito) | sim |

Radar e Lupa podem ser **consultados no meio do trabalho**: um agente que está escrevendo pergunta algo a eles e segue com a resposta.

O perfil Padrão é só leitura. Para mudar algo, duplique e edite (veja [Perfis](#perfis-monte-o-seu-time)).

## Como um pedido funciona

### Pedido direto

Escolha um agente nos chips embaixo do palco e escreva. O pedido vai só para ele.

1. O app grava um **ponto de restauração** quando o projeto é um repositório git. Pasta sem git também funciona, só sem diff e sem Desfazer.
2. O agente trabalha. Você acompanha cada passo no painel da direita.
3. Ao terminar, aparece o **diff**. Você pode **Desfazer** tudo ou só arquivos escolhidos.

Há um pedido por vez por projeto. Os outros entram na fila.

### Pedido ao Time

Com o chip **Time** escolhido, o coordenador do perfil (o Bússola, no Padrão):

1. **Faz a triagem**: dá uma nota de quanto cada agente combina com o pedido e escolhe os candidatos.
2. **Confirma com os candidatos**: cada um responde em uma frase se assume, assume com ajuda ou passa.
3. **Escala o time**: decide quem faz o quê, em que ordem e com qual modelo.
4. **Monta um plano** quando o pedido é grande, ou quando você marca **forçar plano**. Você aprova ou recusa antes de qualquer coisa rodar.
5. **Executa em ondas**: quem não depende de ninguém roda primeiro; quem revisa (a Lupa) entra no fim.
6. **Consolida** o resultado num diff só, com ponto de restauração do pedido inteiro.

**Rodada completa** faz todos os agentes disponíveis responderem no passo 2, não só os candidatos da triagem.

### Durante o trabalho

- **Aprovação de comandos**: ler e editar arquivos dentro do projeto é livre. Comando de shell que mexe fora da pasta, escreve em `.git/` ou usa recursos do shell que não dá para analisar pede a sua aprovação num cartão.
- **Perguntas**: o agente pode parar e te perguntar algo em texto livre.
- **Cancelar**: interrompe o agente; o ponto de restauração continua valendo.

### Instruções que os agentes recebem

Além da persona de cada agente, entram as suas instruções e o que você já ensinou ao Claude Code:

- `~/.claude/CLAUDE.md` e `~/.codex/AGENTS.md` (globais) e `CLAUDE.md`/`AGENTS.md` na raiz do projeto, para todos, inclusive o cérebro da esteira.
- **Memória do projeto** do Claude Code (`~/.claude/projects/<projeto>/memory`): o `MEMORY.md` e as memórias que ele lista.
- **Suas skills** de `~/.claude/skills`: os agentes Claude recebem como skill (com a pasta inteira: template, exemplos, scripts); o Codex recebe o texto e o caminho da pasta.
- **MCPs** instalados no Tutti (veja [MCPs](#mcps)).

Memória e skills vão só para Claude e Codex (pela assinatura): modelos gratuitos do opencode e agentes por API não recebem dados do seu trabalho. Plugins, hooks e permissões do Claude Code continuam de fora.

## Perfis: monte o seu time

Em **👥 → Configurar perfis…** você cria perfis do zero ou duplica o Padrão. Cada projeto lembra o perfil que você escolheu.

- **Até 8 agentes** por perfil, cada um com nome, função, instruções e papel: *só lê*, *revisor* (entra no fim do Time) ou *pode ser consultado*.
- **Coordenador** opcional; sem coordenador, o perfil só aceita pedidos diretos.
- **Transporte por agente**, ou um padrão do perfil:
  - **CLI**: Claude Code, Codex, Antigravity ou opencode, usando a sua assinatura. Pela CLI do opencode, só modelos gratuitos (`opencode/…`).
  - **API (chave)**: OpenRouter, Kimi (Moonshot), OpenAI, Anthropic, Google ou DeepSeek, rodando pelo opencode embutido. Escolha o provedor e o modelo da lista.
- **Mascote pela família do modelo**: Claude, GPT, Gemini ou outro, com tons diferentes quando há vários da mesma família.

### Chaves de API

Em **Configurar perfis… → Chaves de API**:

- A chave fica criptografada pelo **Keychain do macOS** e só vai para o processo do opencode, num arquivo temporário com permissão `0600`. Ela nunca aparece na interface, em logs, no banco em texto claro nem no ambiente das CLIs.
- **API é cobrada por uso.** No Time, todo passo com agente por API exige que você aprove o plano. Agentes por API não são consultados no meio do trabalho.

Para usar DeepSeek ou Kimi: salve a chave, crie um agente com **Transporte = API (chave)**, escolha o provedor e o modelo, e selecione o perfil no 👥.

## MCPs

<p align="center">
  <img src="docs/img/app-mcps.png" alt="A tela de MCPs com o Linear importado: ferramentas separadas em leitura e escrita" width="900" />
</p>

Um MCP dá ferramentas externas aos agentes (ler um card no Linear, consultar um banco, abrir um navegador). Instale pelo app (ícone de tomada na barra da esquerda) ou pelo terminal (`/mcp`):

- **Importar do Claude Code**: traz os MCPs do seu `~/.claude.json` com um clique. O Linear entra sozinho na primeira vez que o Tutti abre; o Playwright entra desligado (os agentes Claude já usam o navegador do Tutti).
- **Adicionar**: nome, comando (ex.: `npx -y mcp-remote https://mcp.linear.app/mcp`) ou URL, variáveis secretas (vão para o Keychain), modo e quais agentes usam.
- Ao salvar, o Tutti conecta, lista as ferramentas e separa **leitura** (`get_`, `list_`, `search_`…) de **escrita**. Dá para mover qualquer uma de lado.

**Quem pode fazer o quê:**

| Agente | Ferramentas de leitura | Ferramentas de escrita |
|---|---|---|
| Claude | livres | só em MCP marcado "pode escrever", e **cada uso pede a sua aprovação** (até no nível Sozinho) |
| Codex | só as de leitura (o Codex nem enxerga as outras) | nunca |
| opencode e APIs | só as de leitura | nunca |
| Antigravity | sem MCP (o `agy` não aceita MCP por sessão sem mexer na config global dele) | nunca |
| Cérebro da esteira | só as de leitura (lê o card do Linear e usa os critérios de aceite no plano) | nunca |
| Líder do terminal | livres | só em MCP marcado "pode escrever", e **cada uso pede o seu OK** (até no automático) |

Segredos de MCP ficam no Keychain e nunca aparecem na linha de comando: o Tutti inicia o MCP por um lançador que lê o segredo de um arquivo temporário e o apaga. No terminal, que não lê o Keychain do app, MCP com segredo fica disponível só pelo app.

<p align="center">
  <img src="docs/img/terminal-mcp.png" alt="O painel /mcp no terminal: o Linear ligado, só leitura, com 38 ferramentas de leitura e 32 de escrita" width="760" />
</p>

## Skills criadas no Tutti

Em **👥 → Skills…**:

1. **Nova skill**: descreva o que a skill deve fazer e escolha **quem cria**.
2. O agente escreve o `SKILL.md` (nome, *quando usar* e instruções em passos). Você pode editar tudo.
3. **Testar**: escreva uma tarefa de exemplo e escolha quem testa. O teste roda só leitura, no projeto aberto.
4. **Ajustar**: quem criou recebe a resposta do teste (e o seu comentário, se houver) e corrige a skill. Sem comentário, ele mesmo avalia se a resposta seguiu a skill.
5. **Usada por**: marque os agentes, de qualquer perfil, e clique em **Salvar skill**.

Como cada agente recebe as skills:

- **Claude Code**: como plugin local do Agent SDK (`tutti:<nome>`). O agente só abre a skill quando a tarefa combina com o *quando usar*.
- **Codex, Antigravity, opencode e agentes por API**: junto com as instruções do agente.

Nada é gravado em `~/.claude`, `~/.codex` nem no seu projeto. Criar, testar e ajustar contam no painel de uso. Com agente por API paga, o botão mostra *(API paga — Provedor)* e o clique é a confirmação.

## Uso e limites das assinaturas

O painel **Uso**, no canto do palco, mostra por ferramenta os tokens gastos e a porcentagem do limite:

- **Claude Code**: limites reais da assinatura (janelas de 5 horas e semanal), lidos do Agent SDK.
- **Codex**: lidos dos registros de sessão locais do Codex.
- **Antigravity e opencode**: estimativa pelos tokens do dia, com teto configurável.
- **API (paga)**: tokens dos agentes por API.

Clique numa linha para ver o detalhe por pedido e por dia e ajustar o aviso (padrão: **90%**, também por ferramenta).

Quando uma ferramenta passa do aviso com um agente trabalhando, aparece um cartão: **Passar** troca o trabalho para outro agente com folga, mantendo o que já foi feito; **Continuar** segue como está.

## Segurança e privacidade

- As CLIs rodam com a **configuração pessoal isolada**: sem plugins, hooks, MCP nem skills dos seus diretórios; só as instruções listadas acima.
- **Chaves de API** de provedores são removidas do ambiente de todas as CLIs. As chaves salvas no app ficam no Keychain e só chegam ao opencode.
- **Consultas** (Radar, Lupa, criar/testar skill) rodam em modo só leitura em todas as ferramentas.
- Tudo fica **local**: conversas, eventos, uso e configurações num SQLite na pasta de dados do app.

| Onde | O quê |
|---|---|
| `~/Library/Application Support/Tutti/` | dados do app instalado |
| `~/Library/Application Support/time-de-agentes/` | dados do app em desenvolvimento (`npm run dev`) |
| `…/time.db` | banco SQLite (projetos, conversas, pedidos, uso, perfis, skills, chaves criptografadas) |
| `…/skill-plugins/<agente>/<versão>/` | plugin de skills de cada agente Claude |
| `…/skill-work/` | pasta vazia onde as skills são criadas |
| `refs/time/runs/<id>/…` no repositório do projeto | pontos de restauração (refs git, sem commits no seu branch) |

## Instalação

### Requisitos

- **macOS** (Apple Silicon ou Intel).
- **git**.
- As ferramentas que o seu perfil usa, instaladas e logadas:

| Ferramenta | Comando | Observação |
|---|---|---|
| Claude Code | `claude` | o Agent SDK do app usa a sua assinatura |
| Codex | `codex` | o SDK do app traz o binário; precisa estar logado |
| Antigravity | `agy` | login em `~/.gemini/antigravity-cli/` |
| opencode | `opencode` | modelos `opencode/*` funcionam sem login |

O app procura as CLIs também em `~/.local/bin`, `~/.opencode/bin` e nas pastas do Homebrew. Agente sem ferramenta pronta aparece travado no palco, com a dica do que falta.

### Escolha como instalar

| | App + terminal | Só o terminal |
|---|---|---|
| O que vem | o app com palco 3D, escritório, navegador e telas de configuração, **mais** o comando `tutti` | só o comando `tutti` |
| Tamanho | ~400 MB (`.dmg`) | ~9 MB para baixar, ~60 MB instalado |
| Precisa | macOS | macOS e **Node.js 22.13+** |
| Claude Code e Codex | vêm embutidos nos SDKs do app | usa o `claude` e o `codex` que você já tem instalados |

Os dois usam o mesmo banco: dá para começar só com o terminal e instalar o app depois (ou o contrário), sem perder conversas, perfis e MCPs. Instalado o app, ele assume o comando `tutti`.

### Só o terminal

```bash
curl -fsSL https://github.com/natan1506/project-tutti/releases/latest/download/install.sh | sh
```

O script confere o Node, baixa o pacote certo para o seu Mac (Apple Silicon ou Intel) para `~/.local/share/tutti` e cria `~/.local/bin/tutti`. Para atualizar, rode de novo. Para remover: `rm -rf ~/.local/share/tutti ~/.local/bin/tutti`.

No pacote só do terminal, MCPs e agentes por API que precisam de segredo (chave) só funcionam pelo app, que guarda os segredos no Keychain.

### Pelo `.dmg` (app + terminal)

1. Baixe o `.dmg` da [última release](https://github.com/natan1506/project-tutti/releases): `arm64` para chip Apple, `x64` para Intel.
2. Abra o `.dmg` e arraste o **Tutti** para **Aplicativos**.
3. Na primeira abertura o macOS pode bloquear, porque o app tem assinatura *ad-hoc* (sem Apple Developer ID). Libere em **Ajustes do Sistema → Privacidade e Segurança → Abrir Mesmo Assim**.

### Pelo código

```bash
npm ci
npm run install-app
```

Isso gera o `.app` na arquitetura do seu Node, fecha o Tutti se estiver aberto, substitui `/Applications/Tutti.app` e apaga as cópias de build em `release/`, para o macOS mostrar um Tutti só.

### Atualizações

O app instalado confere a última release no GitHub 15 s depois de abrir e a cada 6 horas, e mostra um aviso com o botão **Baixar**. Enquanto o repositório for privado, essa consulta não tem acesso e o aviso não aparece.

## Desenvolvimento

Stack: **Electron 45**, **electron-vite**, **React 19**, **TypeScript**, **zustand**, **React Three Fiber**, **vitest**, `node:sqlite`, **zod**, **Playwright** para os testes no app real.

```bash
npm ci            # instala; também troca o nome "Electron" por "Tutti" no Dock em dev
npm run dev       # app em modo desenvolvimento, com recarga
npm test          # testes (vitest)
npm run typecheck # TypeScript
npm run build     # gera out/
npm run package   # gera o .dmg em release/
```

### Testes no app real

Os scripts em `scripts/e2e/` abrem o Electron de verdade com Playwright e salvam prints. Eles chamam as CLIs de verdade, então gastam um pouco de uso. Exemplo:

```bash
npm run build
node scripts/e2e/verify-skills.mjs docs/superpowers/verificacao-skills
```

Os resultados de cada fase estão em `docs/superpowers/verificacao-*/`.

### Spikes

`scripts/spike/` tem os experimentos que confirmaram como cada SDK e CLI se comporta antes de cada fase (resumos em `docs/superpowers/spike-*.md`).

### CI

`.github/workflows/ci.yml` roda `tsc` e `vitest` no macOS a cada push na `main` e em pull requests.

## Release

1. Suba a versão: `npm version X.Y.Z --no-git-tag-version` e faça o commit.
2. Envie a `main` e crie a tag:

```bash
git push origin main
```

```bash
git tag vX.Y.Z && git push origin vX.Y.Z
```

O workflow `.github/workflows/release.yml` confere se a tag bate com a versão do `package.json` e gera os `.dmg` em paralelo, cada um num Mac da própria arquitetura: **arm64** em `macos-latest` e **x64** em `macos-15-intel`. Depois publica os dois na release do GitHub. Se um dos instaladores falhar, o outro sai mesmo assim. Os testes rodam no CI, em Linux.

**Se o GitHub ficar sem máquina macOS** (o job falha com *not acquired by Runner*), há duas saídas:

- rodar de novo no GitHub, sem mudar código:

```bash
gh workflow run Release -f tag=vX.Y.Z
```

- ou montar e publicar daqui mesmo, no commit da tag. O script cria a release ou completa a que já existe, e no fim volta as dependências do seu Mac:

```bash
npm run release:local
```

Use `npm run release:local -- --arch x64` para um instalador só e `-- --dry-run` para montar sem enviar.

O app não usa ASAR (os SDKs executam binários de `node_modules`) e é assinado *ad-hoc* por `build/adhoc-sign.cjs`.

## Arquitetura

```
src/
├── main/                    processo principal (Node)
│   ├── adapters/            uma por ferramenta: claude, codex, antigravity, opencode
│   ├── runs/                ciclo de um pedido: fila, ponto de restauração, agente, diff
│   ├── team/                pedido ao Time: triagem, plano, ondas, esteira, consultas entre agentes
│   ├── profiles/            perfis e agentes removidos
│   ├── skills/              criar/testar/ajustar skills e o plugin dos agentes Claude
│   ├── usage/               uso, limites e troca de agente perto do limite
│   ├── keys/                chaves de API no Keychain
│   ├── policy/              o que roda sozinho e o que pede aprovação
│   ├── git/                 pontos de restauração, diff e desfazer
│   ├── context/             o que cada agente recebe da conversa
│   ├── instructions/        CLAUDE.md / AGENTS.md
│   ├── store/               SQLite
│   ├── tools/               detecção das CLIs
│   ├── updates/             aviso de versão nova
│   ├── core.ts              monta os serviços sem Electron (usado pelo app e pelo terminal)
│   └── ipc.ts               ponte com a interface (entradas validadas)
├── cli/                     o comando `tutti`: tela (Ink), placar, comandos, tela de entrada
├── preload/                 API `window.time` exposta à interface
├── renderer/                interface React
│   ├── components/          chat, cartões (aprovação, plano, diff, limite), perfis, skills
│   ├── stage/               palco 3D e mascotes
│   └── state/               stores zustand
└── shared/                  tipos e regras usados dos dois lados (agentes, perfis, skills, uso)
```

Cada ferramenta tem um **adaptador** com a mesma interface (`run(opts) → eventos`): texto, ferramenta usada, arquivo alterado, uso, limite, fim. O resto do app não sabe qual CLI está por trás.

## Documentação de design

- `docs/superpowers/specs/2026-10-30-time-de-agentes-design.md`: design original (elenco, fluxo, segurança, interface).
- `docs/superpowers/specs/2026-11-01-custos-e-perfis-design.md`: uso, limites e perfis.
- `docs/superpowers/specs/2026-11-09-tutti-terminal-design.md`: o terminal e a esteira.
- `docs/superpowers/specs/2026-11-09-mcps-design.md`: MCPs no Tutti.
- `docs/superpowers/specs/2026-12-08-terminal-conversa-design.md`: o terminal em conversa com o líder (e a cadeia de reserva, no plano 2).
- `docs/superpowers/plans/`: o plano de cada fase.
- `docs/mockups/`: mockup aprovado da tela principal.

## Limitações conhecidas

- Só macOS.
- Sem assinatura Apple Developer: a primeira abertura precisa de liberação manual, e não há atualização automática (só o aviso com link).
- O aviso de versão nova não funciona enquanto o repositório for privado.
- Ainda não implementado do design original: rodada de testes com correção automática, correção a partir da revisão da Lupa e notas/caderno de lições por pedido.
- Skills são só texto (`SKILL.md`), sem scripts nem arquivos extras.
- No terminal, a troca de agente é só por disponibilidade; ainda não escolhe pelo histórico de quem se saiu melhor em cada tipo de tarefa.
- O Antigravity não escreve na esteira (a cerca dele não segura a escrita dentro da pasta) e não recebe MCPs.
- No opencode, a conexão do MCP só foi verificada pela configuração aceita, não com um pedido real.

---

Feito por Natan Souza.
