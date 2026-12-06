import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { execGit } from '../src/main/git/exec'
import { defaultBranchName } from '../src/main/git/operations'
import { pushBranch } from '../src/main/git/sync'
import { mapRulesets } from '../src/main/github-api'

beforeAll(() => {
  process.env['GIT_CONFIG_GLOBAL'] = join(
    tmpdir(),
    'aspen-w2b-no-global-config'
  )
  process.env['GIT_CONFIG_SYSTEM'] = join(
    tmpdir(),
    'aspen-w2b-no-system-config'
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

async function initRepo(dir: string): Promise<void> {
  await execGit(['init', '-q', '-b', 'main', dir], { cwd: dir })
  await execGit(['config', 'user.name', 'Aspen Test'], { cwd: dir })
  await execGit(['config', 'user.email', 'test@example.com'], { cwd: dir })
  writeFileSync(join(dir, 'a.txt'), 'one\n', 'utf8')
  await execGit(['add', '-A'], { cwd: dir })
  await execGit(['commit', '-q', '-m', 'base'], { cwd: dir })
}

// ---------------------------------------------------------------------------
// defaultBranchName
// ---------------------------------------------------------------------------

describe('defaultBranchName', () => {
  it('reads origin/HEAD when the repo was cloned', async () => {
    const bare = tempDir('aspen-w2b-bare-')
    await execGit(['init', '-q', '--bare', '-b', 'main', bare], { cwd: bare })
    const seed = tempDir('aspen-w2b-seed-')
    await initRepo(seed)
    await execGit(['remote', 'add', 'origin', bare], { cwd: seed })
    await execGit(['push', '-q', 'origin', 'main'], { cwd: seed })
    const work = tempDir('aspen-w2b-work-')
    await execGit(['clone', '-q', bare, work], { cwd: work })
    await execGit(['config', 'user.name', 'Aspen Test'], { cwd: work })
    await execGit(['config', 'user.email', 'test@example.com'], { cwd: work })
    expect(await defaultBranchName(work)).toBe('main')
  })

  it('falls back to origin/main when origin/HEAD is unset', async () => {
    const bare = tempDir('aspen-w2b-bare2-')
    await execGit(['init', '-q', '--bare', '-b', 'main', bare], { cwd: bare })
    const seed = tempDir('aspen-w2b-seed2-')
    await initRepo(seed)
    await execGit(['remote', 'add', 'origin', bare], { cwd: seed })
    await execGit(['push', '-q', 'origin', 'main'], { cwd: seed })
    // Fetch without ever setting origin/HEAD.
    await execGit(['fetch', '-q', 'origin', 'main:refs/remotes/origin/main'], {
      cwd: seed
    })
    expect(await defaultBranchName(seed)).toBe('main')
  })

  it('returns null with no origin', async () => {
    const work = tempDir('aspen-w2b-lone-')
    await initRepo(work)
    expect(await defaultBranchName(work)).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// pushBranch ("Push branch commits")
// ---------------------------------------------------------------------------

describe('pushBranch', () => {
  it('publishes a branch with --set-upstream and tracks it', async () => {
    const bare = tempDir('aspen-w2b-push-bare-')
    await execGit(['init', '-q', '--bare', '-b', 'main', bare], { cwd: bare })
    const work = tempDir('aspen-w2b-push-work-')
    await initRepo(work)
    await execGit(['remote', 'add', 'origin', bare], { cwd: work })
    await execGit(['push', '-q', 'origin', 'main'], { cwd: work })
    await execGit(['checkout', '-q', '-b', 'feature'], { cwd: work })
    writeFileSync(join(work, 'a.txt'), 'two\n', 'utf8')
    await execGit(['add', '-A'], { cwd: work })
    await execGit(['commit', '-q', '-m', 'feature commit'], { cwd: work })
    const localSha = (
      await execGit(['rev-parse', 'HEAD'], { cwd: work })
    ).stdout.trim()

    await pushBranch(work, 'feature')

    const remoteSha = (
      await execGit(['rev-parse', 'refs/heads/feature'], { cwd: bare })
    ).stdout.trim()
    expect(remoteSha).toBe(localSha)
    const upstream = (
      await execGit(['rev-parse', '--abbrev-ref', 'feature@{u}'], {
        cwd: work
      })
    ).stdout.trim()
    expect(upstream).toBe('origin/feature')
  })

  it('pushes again once the branch tracks its upstream', async () => {
    const bare = tempDir('aspen-w2b-push2-bare-')
    await execGit(['init', '-q', '--bare', '-b', 'main', bare], { cwd: bare })
    const work = tempDir('aspen-w2b-push2-work-')
    await initRepo(work)
    await execGit(['remote', 'add', 'origin', bare], { cwd: work })
    await execGit(['push', '-q', 'origin', 'main'], { cwd: work })
    await execGit(['checkout', '-q', '-b', 'feature'], { cwd: work })
    writeFileSync(join(work, 'a.txt'), 'two\n', 'utf8')
    await execGit(['add', '-A'], { cwd: work })
    await execGit(['commit', '-q', '-m', 'feature commit'], { cwd: work })
    await pushBranch(work, 'feature')
    // A second commit, pushed through the existing upstream path.
    writeFileSync(join(work, 'a.txt'), 'three\n', 'utf8')
    await execGit(['add', '-A'], { cwd: work })
    await execGit(['commit', '-q', '-m', 'second'], { cwd: work })
    const localSha = (
      await execGit(['rev-parse', 'HEAD'], { cwd: work })
    ).stdout.trim()
    await pushBranch(work, 'feature')
    const remoteSha = (
      await execGit(['rev-parse', 'refs/heads/feature'], { cwd: bare })
    ).stdout.trim()
    expect(remoteSha).toBe(localSha)
  })

  it('refuses branches without an origin', async () => {
    const work = tempDir('aspen-w2b-push3-')
    await initRepo(work)
    await execGit(['checkout', '-q', '-b', 'feature'], { cwd: work })
    await expect(pushBranch(work, 'feature')).rejects.toThrow(/origin/i)
  })

  it('refuses empty branch names', async () => {
    const work = tempDir('aspen-w2b-push4-')
    await initRepo(work)
    await expect(pushBranch(work, '  ')).rejects.toThrow(/branch/i)
  })
})

// ---------------------------------------------------------------------------
// mapRulesets
// ---------------------------------------------------------------------------

describe('mapRulesets', () => {
  it('maps ruleset records', () => {
    expect(
      mapRulesets([
        {
          id: 123,
          name: 'Protect main',
          target: 'branch',
          enforcement: 'active'
        },
        { id: 124, name: 'Tag rules', target: 'tag', enforcement: 'evaluate' }
      ])
    ).toEqual([
      { id: 123, name: 'Protect main', target: 'branch', enforcement: 'active' },
      { id: 124, name: 'Tag rules', target: 'tag', enforcement: 'evaluate' }
    ])
  })

  it('defaults target/enforcement and skips incomplete rows', () => {
    expect(
      mapRulesets([
        { id: 7, name: 'Minimal' },
        { name: 'no id' },
        { id: 8 }
      ])
    ).toEqual([
      { id: 7, name: 'Minimal', target: 'branch', enforcement: 'active' }
    ])
    expect(mapRulesets(null)).toEqual([])
  })
})