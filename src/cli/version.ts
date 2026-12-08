import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

// Aviso de versão nova (desenho terminal-conversa §3.5): o app atualizou, mas este terminal ainda roda a versão antiga.

/** `a > b` comparando cada parte como número (0.8.10 > 0.8.9). */
function newer(a: string, b: string): boolean {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0, y = pb[i] ?? 0
    if (Number.isNaN(x) || Number.isNaN(y)) return false
    if (x !== y) return x > y
  }
  return false
}

export function staleVersionNotice(running: string, installed: string | null): string | null {
  if (!running || !installed || !newer(installed, running)) return null
  return `Versão nova instalada (v${installed}) — feche e abra o tutti.`
}

/** Versão no disco: o package.json do app, dois níveis acima de out/main/cli.js. */
export function readInstalledVersion(cliFile: string): string | null {
  try {
    const v = (JSON.parse(readFileSync(join(dirname(cliFile), '..', '..', 'package.json'), 'utf8')) as { version?: unknown }).version
    return typeof v === 'string' ? v : null
  } catch {
    return null
  }
}
