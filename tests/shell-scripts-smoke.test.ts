import { fileURLToPath } from 'url'
import { expect, it, vi } from 'vitest'
import { getShellScripts } from '../src/main/shell-scripts'

vi.mock('../src/main/windows', () => ({ getMainWindow: () => null }))
vi.mock('../src/main/git/sync', () => ({
  verifyRepository: vi.fn(async () => {})
}))
vi.mock('../src/main/settings', () => ({
  getPublicSettings: vi.fn(async () => ({ terminalShell: null }))
}))

const repoRoot = fileURLToPath(new URL('..', import.meta.url))

it('lists this repository’s own shell scripts with usable rows', async () => {
  const result = await getShellScripts(repoRoot)
  expect(result.error).toBeNull()
  expect(['cmd', 'powershell', 'posix']).toContain(result.dialect)
  expect(result.shellLabel.length).toBeGreaterThan(0)
  const paths = result.scripts.map(s => s.path)
  expect(paths).toContain('scripts/dev.sh')
  expect(paths).toContain('scripts/dev.cmd')
  for (const script of result.scripts) {
    expect(['sh', 'bat', 'cmd']).toContain(script.kind)
    expect(script.command === null || script.command.length).toBeGreaterThan(0)
  }
})