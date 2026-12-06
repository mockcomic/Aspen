import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { execGit } from '../src/main/git/exec'
import {
  getDiffChecks,
  getPathDiff,
  parseDiffCheckOutput
} from '../src/main/git/diff'

beforeAll(() => {
  process.env['GIT_CONFIG_GLOBAL'] = join(
    tmpdir(),
    'aspen-diffcheck-no-global-config'
  )
  process.env['GIT_CONFIG_SYSTEM'] = join(
    tmpdir(),
    'aspen-diffcheck-no-system-config'
  )
})

const dirs: string[] = []

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

async function initRepo(): Promise<string> {
  const dir = tempDir('aspen-diffcheck-')
  await execGit(['init', '-q', '-b', 'main', dir], { cwd: dir })
  await execGit(['config', 'user.name', 'Aspen Test'], { cwd: dir })
  await execGit(['config', 'user.email', 'test@example.com'], { cwd: dir })
  return dir
}

// ---------------------------------------------------------------------------
// parseDiffCheckOutput (pure)
// ---------------------------------------------------------------------------

describe('parseDiffCheckOutput', () => {
  it('parses path:line:message lines', () => {
    expect(
      parseDiffCheckOutput(
        'a.txt:3: trailing whitespace.\nb.txt:12: space before tab in indent.\n'
      )
    ).toEqual([
      { line: 3, message: 'trailing whitespace.' },
      { line: 12, message: 'space before tab in indent.' }
    ])
  })

  it('skips malformed lines and handles empty output', () => {
    expect(parseDiffCheckOutput('')).toEqual([])
    expect(parseDiffCheckOutput('weird line without numbers\n')).toEqual([])
    expect(parseDiffCheckOutput('a.txt:0: trailing whitespace.\n')).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// getDiffChecks (real git)
// ---------------------------------------------------------------------------

describe('getDiffChecks', () => {
  it('flags trailing whitespace introduced in the working tree', async () => {
    const dir = await initRepo()
    writeFileSync(join(dir, 'a.txt'), 'clean\n', 'utf8')
    await execGit(['add', '-A'], { cwd: dir })
    await execGit(['commit', '-q', '-m', 'base'], { cwd: dir })

    writeFileSync(join(dir, 'a.txt'), 'clean\ntrailing   \n', 'utf8')

    const checks = await getDiffChecks(dir)
    expect(checks).toEqual([{ line: 2, message: 'trailing whitespace.' }])
  })

  it('scopes to one path and stays quiet on clean trees', async () => {
    const dir = await initRepo()
    writeFileSync(join(dir, 'a.txt'), 'clean\n', 'utf8')
    writeFileSync(join(dir, 'b.txt'), 'clean\n', 'utf8')
    await execGit(['add', '-A'], { cwd: dir })
    await execGit(['commit', '-q', '-m', 'base'], { cwd: dir })

    expect(await getDiffChecks(dir)).toEqual([])

    writeFileSync(join(dir, 'a.txt'), 'dirty  \n', 'utf8')
    writeFileSync(join(dir, 'b.txt'), 'dirty  \n', 'utf8')
    expect(await getDiffChecks(dir, 'b.txt')).toEqual([
      { line: 1, message: 'trailing whitespace.' }
    ])
  })
})

// ---------------------------------------------------------------------------
// getPathDiff hideWhitespace (-w)
// ---------------------------------------------------------------------------

describe('getPathDiff hideWhitespace', () => {
  it('shows whitespace-only changes normally and hides them with -w', async () => {
    const dir = await initRepo()
    writeFileSync(join(dir, 'a.txt'), 'one\n two\n', 'utf8')
    await execGit(['add', '-A'], { cwd: dir })
    await execGit(['commit', '-q', '-m', 'base'], { cwd: dir })

    // Whitespace-only change in the working tree.
    writeFileSync(join(dir, 'a.txt'), 'one\n two \n', 'utf8')

    const normal = await getPathDiff(dir, 'a.txt')
    expect(normal).toContain('two ')
    expect(normal.trim().length).toBeGreaterThan(0)

    const hidden = await getPathDiff(dir, 'a.txt', undefined, true)
    expect(hidden).toBe('')
  })

  it('still shows real changes alongside whitespace noise with -w', async () => {
    const dir = await initRepo()
    writeFileSync(join(dir, 'a.txt'), 'one\n two\n', 'utf8')
    await execGit(['add', '-A'], { cwd: dir })
    await execGit(['commit', '-q', '-m', 'base'], { cwd: dir })

    writeFileSync(join(dir, 'a.txt'), 'one\n two \nthree\n', 'utf8')

    const hidden = await getPathDiff(dir, 'a.txt', undefined, true)
    expect(hidden).toContain('+three')
    // The whitespace-only change to " two" must not appear as a +/- line
    // (it stays context under -w).
    expect(
      hidden.split('\n').filter(l => /^[-+]/.test(l) && l.includes('two'))
    ).toEqual([])
  })

  it('still synthesizes a whole-file diff for untracked files with -w', async () => {
    const dir = await initRepo()
    writeFileSync(join(dir, 'fresh.txt'), 'hello\n', 'utf8')
    const diff = await getPathDiff(dir, 'fresh.txt', undefined, true)
    expect(diff).toContain('+hello')
  })
})