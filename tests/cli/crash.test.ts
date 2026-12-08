import { describe, expect, it } from 'vitest'
import { pipeErrorNotice } from '../../src/cli/crash'

describe('cano quebrado não derruba o terminal', () => {
  it('EPIPE vira aviso; outros erros não', () => {
    const e = Object.assign(new Error('write EPIPE'), { code: 'EPIPE', syscall: 'write' })
    expect(pipeErrorNotice(e)).toBe('Um processo de agente fechou antes de receber tudo (write EPIPE). O pedido segue; se aquele passo falhar, ele avisa.')
    expect(pipeErrorNotice(Object.assign(new Error('x'), { code: 'ECONNRESET' }))).toContain('ECONNRESET')
    expect(pipeErrorNotice(new Error('outra coisa'))).toBeNull()
    expect(pipeErrorNotice('texto')).toBeNull()
  })
})
