import { render } from 'ink'
import { MOUSE_OFF, MOUSE_ON, wheelStdin } from './mouse'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createCore } from '../main/core'
import { App } from './App'
import { Session } from './session'
import { readInstalledVersion, staleVersionNotice } from './version'
import { pipeErrorNotice } from './crash'

// Entrada do comando `tutti` (spec tutti-terminal §6): roda com o Node do Electron (ELECTRON_RUN_AS_NODE)
// e abre o mesmo banco do app. Não lê chaves de API: agentes por API ficam indisponíveis aqui.

declare const __TUTTI_VERSION__: string

const noKeys = {
  isAvailable: () => false,
  encrypt: (): Buffer => { throw new Error('KEYCHAIN_UNAVAILABLE') },
  decrypt: (): string => { throw new Error('KEYCHAIN_UNAVAILABLE') },
}

const VERSION = typeof __TUTTI_VERSION__ === 'string' ? __TUTTI_VERSION__ : ''

/** Terminais que falam o protocolo kitty (Shift+Enter diferente de Enter): liga direto, sem esperar a resposta da consulta. */
const KITTY_TERMINALS = new Set(['WarpTerminal', 'iTerm.app', 'ghostty', 'kitty', 'WezTerm'])

async function main() {
  const arg = process.argv[2]
  if (arg === '--version' || arg === '-v') { console.log(`tutti ${VERSION}`); return }
  if (arg === '--help' || arg === '-h') {
    console.log('tutti — time de agentes no terminal.\nAbra dentro de um repositório e escreva o pedido. Dentro, digite / para ver os comandos.\n  tutti --version   mostra a versão')
    return
  }
  const dataDir = process.env.TUTTI_DATA_DIR ?? join(homedir(), 'Library', 'Application Support', 'Tutti')
  let session: Session | undefined
  const core = await createCore({
    dataDir, crypto: noKeys,
    emit: (runId, ev) => session?.onEvent(runId, ev),
    onUsage: s => session?.onUsage(s),
  })
  session = await Session.open(core, process.cwd(), VERSION)
  process.on('uncaughtException', e => {
    const notice = pipeErrorNotice(e)
    if (notice) { session?.say(notice, 'gray'); return }
    out.write(MOUSE_OFF)
    ink?.unmount()
    console.error(`Tutti caiu: ${e instanceof Error ? e.stack ?? e.message : String(e)}`)
    process.exit(1)
  })
  const stopPolling = core.usage.startPolling()
  // Ao abrir e a cada hora: o app atualizou por baixo deste terminal? Avisa uma vez por versão.
  let warned = ''
  const checkVersion = () => {
    const installed = readInstalledVersion(process.argv[1] ?? '')
    const notice = staleVersionNotice(VERSION, installed)
    if (notice && installed !== warned) { warned = installed!; session!.say(notice, 'yellow') }
  }
  checkVersion()
  const versionTimer = setInterval(checkVersion, 60 * 60_000)
  versionTimer.unref()
  const out = process.stdout
  let ink: ReturnType<typeof render> | undefined
  const input = wheelStdin(process.stdin)
  const close = async () => {
    stopPolling()
    clearInterval(versionTimer)
    out.write(MOUSE_OFF)
    ink?.unmount()
    await core.close()
    process.exit(0)
  }
  const draw = () => <App session={session!} exit={() => void close()} width={out.columns || 100} height={out.rows || 40} onWheel={input.onWheel} />
  // kitty: o terminal que suporta (Warp, iTerm2, Ghostty, kitty) diferencia Shift+Enter de Enter.
  ink = render(draw(), { stdin: input.stdin, exitOnCtrlC: false, alternateScreen: true, kittyKeyboard: { mode: KITTY_TERMINALS.has(process.env.TERM_PROGRAM ?? '') ? 'enabled' : 'auto' } })
  // Roda do mouse rola a conversa (sem isto o terminal a transforma em ↑/↓).
  out.write(MOUSE_ON)
  out.on('resize', () => ink?.rerender(draw()))
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(sig, () => void close())
}

void main().catch(e => {
  console.error(`Tutti não abriu: ${e instanceof Error ? e.message : String(e)}`)
  process.exit(1)
})
