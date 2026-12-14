import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { execGit } from '../src/main/git/exec'
import { compareBranches } from '../src/main/git/compare'

beforeAll(() => {
  process.env['GIT_CONFIG_GLOBAL'] = join(
    tmpdir(),
    'aspen-cmp-no-global-config'
  )
  process.env['GIT_CONFIG_SYSTEM'] = join(
    tmpdir(),
    'aspen-cmp-no-system-config'
  )
})

const repos: string[] = []

async function makeRepo(): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'aspen-cmp-'))
  repos.push(dir)
  await execGit(['init', '-q', '-b', 'main'], { cwd: dir })
  await execGit(['config', 'user.name', 'Aspen Test'], { cwd: dir })
  await execGit(['config', 'user.email', 'test@example.com'], { cwd: dir })
  writeFileSync(join(dir, 'a.txt'), 'one\n', 'utf8')
  await execGit(['add', '-A'], { cwd: dir })
  await execGit(['commit', '-q', '-m', 'c1'], { cwd: dir })
  writeFileSync(join(dir, 'b.txt'), 'two\n', 'utf8')
  await execGit(['add', '-A'], { cwd: dir })
  await execGit(['commit', '-q', '-m', 'c2'], { cwd: dir })
  return dir
}

afterAll(() => {
  for (const r of repos) rmSync(r, { recursive: true, force: true })
})

describe('compareBranches', () => {
  it('reports divergence, per-side commits and a clean merge', async () => {
    const dir = await makeRepo()
    await execGit(['checkout', '-q', '-b', 'feature', 'HEAD~1'], { cwd: dir })
    writeFileSync(join(dir, 'a.txt'), 'feature one\n', 'utf8')
    await execGit(['add', '-A'], { cwd: dir })
    await execGit(['commit', '-q', '-m', 'f1'], { cwd: dir })
    await execGit(['checkout', '-q', 'main'], { cwd: dir })

    const result = await compareBranches(dir, 'feature')
    expect(result.ahead).toBe(1) 
    expect(result.behind).toBe(1) 
    expect(result.headCommits.map(c => c.summary)).toEqual(['c2'])
    expect(result.baseCommits.map(c => c.summary)).toEqual(['f1'])
    expect(result.mergeable).toBe('clean')
  })

  it('flags a merge that would conflict', async () => {
    const dir = await makeRepo()

    writeFileSync(join(dir, 'a.txt'), 'main one\n', 'utf8')
    await execGit(['add', '-A'], { cwd: dir })
    await execGit(['commit', '-q', '-m', 'c3'], { cwd: dir })
    await execGit(['checkout', '-q', '-b', 'other', 'HEAD~2'], { cwd: dir })
    writeFileSync(join(dir, 'a.txt'), 'other one\n', 'utf8')
    await execGit(['add', '-A'], { cwd: dir })
    await execGit(['commit', '-q', '-m', 'o1'], { cwd: dir })
    await execGit(['checkout', '-q', 'main'], { cwd: dir })

    const result = await compareBranches(dir, 'other')
    expect(result.mergeable).toBe('conflicts')
    expect(result.behind).toBe(1) 
    expect(result.ahead).toBe(2) 
  })

  it('handles a strict fast-forward relationship', async () => {
    const dir = await makeRepo()
    await execGit(['checkout', '-q', '-b', 'feature', 'HEAD~1'], { cwd: dir })
    writeFileSync(join(dir, 'a.txt'), 'feature one\n', 'utf8')
    await execGit(['add', '-A'], { cwd: dir })
    await execGit(['commit', '-q', '-m', 'f1'], { cwd: dir })
    await execGit(['commit', '-q', '--allow-empty', '-m', 'f2'], { cwd: dir })
    await execGit(['checkout', '-q', 'main'], { cwd: dir })

    await execGit(['checkout', '-q', '-b', 'feature-tip', 'feature'], { cwd: dir })
    await execGit(['checkout', '-q', 'main'], { cwd: dir })

    const result = await compareBranches(dir, 'feature-tip')
    expect(result.behind).toBe(2) 
    expect(result.ahead).toBe(1) 
    expect(result.mergeable).toBe('clean')
  })

  it('rejects an unknown ref', async () => {
    const dir = await makeRepo()
    await expect(compareBranches(dir, 'nosuchbranch')).rejects.toThrow(
      /not a branch or commit/
    )
  })

  it('rejects an empty ref', async () => {
    const dir = await makeRepo()
    await expect(compareBranches(dir, '   ')).rejects.toThrow(
      /pick a branch/i
    )
  })
})