import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readInstalledVersion, staleVersionNotice } from '../../src/cli/version'

describe('aviso de versão nova', () => {
  it('avisa só quando a instalada é mais nova', () => {
    expect(staleVersionNotice('0.8.9', '0.8.10')).toBe('Versão nova instalada (v0.8.10) — feche e abra o tutti.')
    expect(staleVersionNotice('0.8.10', '0.8.10')).toBeNull()
    expect(staleVersionNotice('0.8.10', null)).toBeNull()
    expect(staleVersionNotice('0.9.0', '0.8.12')).toBeNull()
    expect(staleVersionNotice('', '0.9.0')).toBeNull()
  })

  it('lê a versão do package.json dois níveis acima do cli.js', () => {
    const app = mkdtempSync(join(tmpdir(), 'app-'))
    mkdirSync(join(app, 'out', 'main'), { recursive: true })
    writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'tutti', version: '0.9.1' }))
    expect(readInstalledVersion(join(app, 'out', 'main', 'cli.js'))).toBe('0.9.1')
    expect(readInstalledVersion(join(mkdtempSync(join(tmpdir(), 'vazio-')), 'out', 'main', 'cli.js'))).toBeNull()
  })
})
