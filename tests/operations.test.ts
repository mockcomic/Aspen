import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { execGit } from '../src/main/git/exec'
import { buildLogArgs, parseDecoratedTags } from '../src/main/git/log'
import {
  checkoutCommit,
  cherryPickCommits,
  createWorktree,
  deleteWorktree,
  listWorktrees,
  moveWorktree,
  parseWorktreePorcelain,
  resetToCommit
} from '../src/main/git/operations'
import { createTag, deleteTag, listTags } from '../src/main/git/tags'
import { getStatus } from '../src/main/git/status'

const FIELD = String.fromCharCode(0x1f)

describe('parseDecoratedTags', () => {
  it('pulls tag names out of a %D decoration list', () => {
    expect(
      parseDecoratedTags('HEAD -> main, origin/main, tag: v1.0, tag: v1.1')
    ).toEqual(['v1.0', 'v1.1'])
  })

  it('returns nothing for undecorated commits', () => {
    expect(parseDecoratedTags('')).toEqual([])
    expect(parseDecoratedTags('HEAD -> main')).toEqual([])
  })

  it('handles a single tag and surrounding whitespace', () => {
    expect(parseDecoratedTags(' tag: v2.0 ')).toEqual(['v2.0'])
  })

  it('keeps slash-y and dotted tag names intact', () => {
    expect(parseDecoratedTags('tag: release/2026.12')).toEqual([
      'release/2026.12'
    ])
  })
})

describe('buildLogArgs decorations', () => {
  it('asks git for the decoration field between subject and body', () => {
    const format = buildLogArgs().find(a => a.startsWith('--format='))
    expect(format).toContain(`%s${FIELD}%D${FIELD}%B`)
  })
})

describe('parseWorktreePorcelain', () => {
  it('parses the main and linked worktrees', () => {
    const out = [
      'worktree C:/repos/app',
      'HEAD aaa111',
      'branch refs/heads/main',
      '',
      'worktree C:/repos/app-wt',
      'HEAD bbb222',
      'branch refs/heads/feature/x',
      ''
    ].join('\n')
    const parsed = parseWorktreePorcelain(out)
    expect(parsed).toHaveLength(2)
    expect(parsed[0]).toMatchObject({
      path: 'C:/repos/app',
      branch: 'main',
      isMain: true,
      detached: false
    })
    expect(parsed[1]).toMatchObject({
      path: 'C:/repos/app-wt',
      branch: 'feature/x',
      isMain: false
    })
  })

  it('flags detached, locked and prunable worktrees', () => {
    const out = [
      'worktree C:/repos/app',
      'HEAD ccc333',
      'detached',
      'locked reason here',
      '',
      'worktree C:/repos/gone',
      'HEAD ddd444',
      'branch refs/heads/oops',
      'prunable gitdir file points to non-existent location'
    ].join('\n')
    const parsed = parseWorktreePorcelain(out)
    expect(parsed[0]).toMatchObject({ detached: true, locked: true, branch: null })
    expect(parsed[1]).toMatchObject({ prunable: true, branch: 'oops' })
  })

  it('returns nothing for empty output', () => {
    expect(parseWorktreePorcelain('')).toEqual([])
    expect(parseWorktreePorcelain('\n \n')).toEqual([])
  })
})

let repo = ''
let wtRoot = ''

function git(args: ReadonlyArray<string>): Promise<string> {
  return execGit(args, { cwd: repo, timeoutMs: 30_000 }).then(r =>
    (r.stdout + r.stderr).trim()
  )
}

async function commitAll(message: string): Promise<string> {
  await execGit(['add', '-A'], { cwd: repo })
  await execGit(
    ['commit', '--quiet', '--no-verify', '--allow-empty', '-m', message],
    { cwd: repo }
  )
  return (await execGit(['rev-parse', 'HEAD'], { cwd: repo })).stdout.trim()
}

beforeAll(async () => {
  process.env['GIT_CONFIG_GLOBAL'] = join(tmpdir(), 'aspen-ops-no-global-config')
  process.env['GIT_CONFIG_SYSTEM'] = join(tmpdir(), 'aspen-ops-no-system-config')
  repo = mkdtempSync(join(tmpdir(), 'aspen-ops-'))
  wtRoot = mkdtempSync(join(tmpdir(), 'aspen-ops-wt-'))
  await execGit(['init', '-q', '-b', 'main'], { cwd: repo })
  await execGit(['config', 'user.name', 'Aspen Test'], { cwd: repo })
  await execGit(['config', 'user.email', 'test@example.com'], { cwd: repo })
  writeFileSync(join(repo, 'a.txt'), 'one\n', 'utf8')
  await commitAll('first')
  writeFileSync(join(repo, 'b.txt'), 'two\n', 'utf8')
  await commitAll('second')
})

afterAll(() => {
  rmSync(repo, { recursive: true, force: true })
  rmSync(wtRoot, { recursive: true, force: true })
})

describe('tags', () => {
  it('creates, lists and deletes an annotated tag', async () => {
    const sha = (await execGit(['rev-parse', 'HEAD'], { cwd: repo })).stdout.trim()
    await createTag(repo, 'v1.0', sha)
    const tags = await listTags(repo)
    expect(tags.map(t => t.name)).toContain('v1.0')
    expect(tags.find(t => t.name === 'v1.0')?.sha).toBeTruthy()

    await deleteTag(repo, 'v1.0')
    expect((await listTags(repo)).map(t => t.name)).not.toContain('v1.0')
  })

  it('refuses duplicates, spaces and unknown commits', async () => {
    const sha = (await execGit(['rev-parse', 'HEAD'], { cwd: repo })).stdout.trim()
    await createTag(repo, 'dup', sha)
    await expect(createTag(repo, 'dup', sha)).rejects.toThrow(/already exists/)
    await expect(createTag(repo, 'two words', sha)).rejects.toThrow(/spaces/)
    await expect(createTag(repo, 'v-x', 'nosuchcommit')).rejects.toThrow(
      /not a commit/
    )
    await deleteTag(repo, 'dup')
  })

  it('shows tags on the commits that carry them', async () => {
    const sha = (await execGit(['rev-parse', 'HEAD'], { cwd: repo })).stdout.trim()
    await createTag(repo, 'shown', sha)
    const { getLog } = await import('../src/main/git/log')
    const commits = await getLog(repo, { maxCount: 5 })
    const tagged = commits.find(c => c.sha === sha)
    expect(tagged?.tags).toContain('shown')
    await deleteTag(repo, 'shown')
  })
})

describe('checkoutCommit strategies', () => {
  it('stashes local changes first with stash-on-current-branch', async () => {
    writeFileSync(join(repo, 'dirty.txt'), 'wip\n', 'utf8')
    const first = (await execGit(['rev-parse', 'HEAD~1'], { cwd: repo })).stdout.trim()
    await checkoutCommit(repo, first, 'stash-on-current-branch')
    expect((await getStatus(repo)).files).toHaveLength(0)
    const stashes = await import('../src/main/git/stash').then(m =>
      m.listStashes(repo)
    )
    expect(stashes.length).toBeGreaterThan(0)
    await execGit(['checkout', '-q', 'main'], { cwd: repo })
    await execGit(['stash', 'pop'], { cwd: repo })
    rmSync(join(repo, 'dirty.txt'), { force: true })
  })

  it('carries changes along with move-to-new-branch', async () => {
    writeFileSync(join(repo, 'carry.txt'), 'carry\n', 'utf8')
    const first = (await execGit(['rev-parse', 'HEAD~1'], { cwd: repo })).stdout.trim()
    await checkoutCommit(repo, first, 'move-to-new-branch')
    const status = await getStatus(repo)
    expect(status.files.some(f => f.path === 'carry.txt')).toBe(true)
    await execGit(['checkout', '-q', 'main'], { cwd: repo })
    rmSync(join(repo, 'carry.txt'), { force: true })
  })

  it('refuses an unknown commit', async () => {
    await expect(checkoutCommit(repo, 'deadbeef', 'ignore')).rejects.toThrow(
      /not a commit/
    )
  })
})

describe('resetToCommit', () => {
  it('hard, mixed and soft all move HEAD', async () => {
    const head = (await execGit(['rev-parse', 'HEAD'], { cwd: repo })).stdout.trim()
    const first = (await execGit(['rev-parse', 'HEAD~1'], { cwd: repo })).stdout.trim()

    await resetToCommit(repo, head, 'hard')
    expect((await execGit(['rev-parse', 'HEAD'], { cwd: repo })).stdout.trim()).toBe(head)

    await resetToCommit(repo, first, 'mixed')
    expect((await execGit(['rev-parse', 'HEAD'], { cwd: repo })).stdout.trim()).toBe(first)

    await resetToCommit(repo, head, 'soft')
    expect((await execGit(['rev-parse', 'HEAD'], { cwd: repo })).stdout.trim()).toBe(head)
    // soft reset staged the dropped commit's changes
    const status = await getStatus(repo)
    expect(status.files.some(f => f.staged)).toBe(true)
    await execGit(['reset', '--hard', '-q', head], { cwd: repo })
  })
})

describe('cherryPickCommits', () => {
  it('cherry-picks several commits oldest-first', async () => {
    // s1/s2 live on main; cp-target branches off before them so the picks
    // actually apply somewhere new.
    writeFileSync(join(repo, 'a1.txt'), 'a1\n', 'utf8')
    const s1 = await commitAll('cp one')
    writeFileSync(join(repo, 'a2.txt'), 'a2\n', 'utf8')
    const s2 = await commitAll('cp two')

    await git(['checkout', '-q', '-b', 'cp-target', 'main~2'])
    // log order is newest-first; the verb must reorder for git
    await cherryPickCommits(repo, [s2, s1])
    const log = await git(['log', '--format=%s', '-3'])
    expect(log).toContain('cp one')
    expect(log).toContain('cp two')

    await git(['checkout', '-q', 'main'])
    await git(['branch', '-D', 'cp-target'])
  })

  it('refuses an empty selection', async () => {
    await expect(cherryPickCommits(repo, [])).rejects.toThrow(/at least one/)
  })
})

describe('worktrees', () => {
  const norm = (p: string) => p.replace(/\\/g, '/')

  it('creates, lists, moves and deletes a worktree', async () => {
    const before = await listWorktrees(repo)
    expect(before).toHaveLength(1)
    expect(before[0].isMain).toBe(true)

    const dest = join(wtRoot, 'wt-one')
    await createWorktree(repo, dest, undefined, 'wt-branch')
    const after = await listWorktrees(repo)
    expect(after).toHaveLength(2)
    const linked = after.find(w => norm(w.path) === norm(dest))
    expect(linked?.branch).toBe('wt-branch')
    expect(linked?.isMain).toBe(false)

    const moved = join(wtRoot, 'wt-moved')
    await moveWorktree(repo, dest, moved)
    const afterMove = await listWorktrees(repo)
    expect(afterMove.some(w => norm(w.path) === norm(moved))).toBe(true)

    await deleteWorktree(repo, moved, true)
    expect(await listWorktrees(repo)).toHaveLength(1)
    await git(['branch', '-D', 'wt-branch'])
  })

  it('checks out an existing branch into a new worktree', async () => {
    await git(['checkout', '-q', '-b', 'wt-existing', 'main'])
    await git(['checkout', '-q', 'main'])
    const dest = join(wtRoot, 'wt-two')
    await createWorktree(repo, dest, 'wt-existing')
    const after = await listWorktrees(repo)
    expect(after.find(w => norm(w.path) === norm(dest))?.branch).toBe(
      'wt-existing'
    )
    await deleteWorktree(repo, dest, true)
    await git(['branch', '-D', 'wt-existing'])
  })
})