// Um processo filho (claude, codex, opencode) que fecha enquanto o Tutti ainda escreve nele dá EPIPE num socket sem
// tratamento — o SDK do Codex, por exemplo, escreve o pedido no stdin sem ouvir erro. Isso não pode derrubar o terminal:
// o passo daquele agente falha sozinho (o processo saiu) e o resto segue.

const PIPE_CODES = new Set(['EPIPE', 'ECONNRESET', 'ERR_STREAM_DESTROYED'])

export function pipeErrorNotice(e: unknown): string | null {
  const code = e instanceof Error ? (e as NodeJS.ErrnoException).code : undefined
  if (!code || !PIPE_CODES.has(code)) return null
  const msg = (e as Error).message
  return `Um processo de agente fechou antes de receber tudo (${msg.includes(code) ? msg : code}). O pedido segue; se aquele passo falhar, ele avisa.`
}
