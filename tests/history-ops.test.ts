import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { execGit } from '../src/main/git/exec'
import { getLog } from '../src/main/git/log'
import {
  buildReorderTodo,
  buildSquashTodo,
  reorderCommits,
  squashCommits
} from '../src/main/git/history-ops'

beforeAll(() => {
  process.env['GIT_CONFIG_GLOBAL'] = join(
    tmpdir(),
    'aspen-hist-no-global-config'
  )
  process.env['GIT_CONFIG_SYSTEM'] = join(
    tmpdir(),
    'aspen-hist-no-system-config'
  )
})

const repos: string[] = []

async function makeRepo(): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'aspen-hist-'))
  repos.push(dir)
  await execGit(['init', '-q', '-b', 'main'], { cwd: dir })
  await execGit(['config', 'user.name', 'Aspen Test'], { cwd: dir })
  await execGit(['config', 'user.email', 'test@example.com'], { cwd: dir })
  for (const name of ['first', 'second', 'third', 'fourth']) {
    writeFileSync(join(dir, `${name}.txt`), `${name}\n`, 'utf8')
    await execGit(['add', '-A'], { cwd: dir })
    await execGit(['commit', '-q', '-m', name], { cwd: dir })
  }
  return dir
}

afterAll(() => {
  for (const r of repos) rmSync(r, { recursive: true, force: true })
})

async function sha(dir: string, rev: string): Promise<string> {
  const r = await execGit(['rev-parse', rev], { cwd: dir })
  return r.stdout.trim()
}

// ---------------------------------------------------------------------------
// Pure todo builders (GitHub Desktop's reorder.ts / squash.ts algorithms)
// ---------------------------------------------------------------------------

const COMMITS = [
  { sha: 'd4', summary: 'fourth' },
  { sha: 'c3', summary: 'third' },
  { sha: 'b2', summary: 'second' },
  { sha: 'a1', summary: 'first' }
]

describe('buildReorderTodo', () => {
  const actions = (todo: string[]) =>
    todo.map(line => line.split(' ').slice(0, 2).join(' '))

  it('moves a commit to the end of the history', () => {
    const todo = buildReorderTodo(COMMITS, new Set(['a1']), null)
    expect(actions(todo)).toEqual([
      'pick b2',
      'pick c3',
      'pick d4',
      'pick a1'
    ])
  })

  it('moves a commit right before the anchor', () => {
    const todo = buildReorderTodo(COMMITS, new Set(['a1']), 'c3')
    expect(actions(todo)).toEqual([
      'pick b2',
      'pick a1',
      'pick c3',
      'pick d4'
    ])
  })

  it('keeps non-contiguous selections together, in log order', () => {
    const todo = buildReorderTodo(COMMITS, new Set(['a1', 'c3']), 'd4')
    expect(actions(todo)).toEqual([
      'pick b2',
      'pick a1',
      'pick c3',
      'pick d4'
    ])
  })

  it('writes pick lines carrying the subject', () => {
    const todo = buildReorderTodo(COMMITS, new Set(['a1']), null)
    expect(todo[0]).toMatch(/^pick b2 second$/)
    expect(todo.some(l => l.endsWith(' first'))).toBe(true)
  })

  it('throws when the anchor is not in the range', () => {
    expect(() =>
      buildReorderTodo(COMMITS, new Set(['a1']), 'zzz')
    ).toThrow(/not found/)
  })
})

describe('buildSquashTodo', () => {
  const actions = (todo: string[]) =>
    todo.map(line => line.split(' ').slice(0, 2).join(' '))

  it('folds older commits onto the onto commit', () => {
    const todo = buildSquashTodo(COMMITS, new Set(['a1', 'b2']), 'c3')
    expect(actions(todo)).toEqual([
      'pick a1',
      'squash b2',
      'squash c3',
      'pick d4'
    ])
  })

  it('folds everything onto the newest commit', () => {
    const todo = buildSquashTodo(COMMITS, new Set(['a1', 'b2', 'c3']), 'd4')
    expect(actions(todo)).toEqual([
      'pick a1',
      'squash b2',
      'squash c3',
      'squash d4'
    ])
  })

  it('refuses when the onto commit is among the squashed ones', () => {
    expect(() =>
      buildSquashTodo(COMMITS, new Set(['a1', 'd4']), 'd4')
    ).toThrow(/cannot contain/)
  })

  it('throws when the onto commit is not in the range', () => {
    expect(() => buildSquashTodo(COMMITS, new Set(['a1']), 'zzz')).toThrow(
      /not found/
    )
  })
})

// ---------------------------------------------------------------------------
// Integration: real rebase -i runs
// ---------------------------------------------------------------------------

describe('reorderCommits', () => {
  it('moves the oldest commit before the newest', async () => {
    const dir = await makeRepo()
    const first = await sha(dir, 'HEAD~3')
    const fourth = await sha(dir, 'HEAD')
    await reorderCommits(dir, [first], fourth)
    const log = await getLog(dir, { maxCount: 10 })
    expect(log.map(c => c.summary)).toEqual([
      'fourth',
      'first',
      'third',
      'second'
    ])
    expect(existsSync(join(dir, 'first.txt'))).toBe(true)
    expect(existsSync(join(dir, 'fourth.txt'))).toBe(true)
  })

  it('moves several commits to the end of the history', async () => {
    const dir = await makeRepo()
    const first = await sha(dir, 'HEAD~3')
    const second = await sha(dir, 'HEAD~2')
    await reorderCommits(dir, [first, second], null)
    const log = await getLog(dir, { maxCount: 10 })
    // The moved commits replay last, so they end up newest-first.
    expect(log.map(c => c.summary)).toEqual([
      'second',
      'first',
      'fourth',
      'third'
    ])
  })

  it('refuses a dirty tree', async () => {
    const dir = await makeRepo()
    writeFileSync(join(dir, 'dirty.txt'), 'x\n', 'utf8')
    const head = await sha(dir, 'HEAD')
    await expect(reorderCommits(dir, [head], null)).rejects.toThrow(
      /commit or stash/i
    )
  })

  it('refuses a detached HEAD', async () => {
    const dir = await makeRepo()
    const head = await sha(dir, 'HEAD')
    await execGit(['checkout', '-q', '--detach'], { cwd: dir })
    await expect(reorderCommits(dir, [head], null)).rejects.toThrow(
      /detached/i
    )
    await execGit(['checkout', '-q', 'main'], { cwd: dir })
  })

  it('rejects an unknown commit', async () => {
    const dir = await makeRepo()
    await expect(
      reorderCommits(dir, ['nosuchsha123'], null)
    ).rejects.toThrow(/not in the history/)
  })
})

describe('squashCommits', () => {
  it('folds commits into one with the given message', async () => {
    const dir = await makeRepo()
    const first = await sha(dir, 'HEAD~3')
    const second = await sha(dir, 'HEAD~2')
    const fourth = await sha(dir, 'HEAD')
    await squashCommits(dir, [first, second], fourth, 'squashed all')
    const log = await getLog(dir, { maxCount: 10 })
    // The fold replays after the uncommitted-older picks: third, then the
    // squashed commit (newest).
    expect(log.map(c => c.summary)).toEqual(['squashed all', 'third'])
    // every file survived the fold
    for (const name of ['first', 'second', 'third', 'fourth']) {
      expect(existsSync(join(dir, `${name}.txt`))).toBe(true)
    }
  })

  it('refuses when the onto commit is among the squashed ones', async () => {
    const dir = await makeRepo()
    const head = await sha(dir, 'HEAD')
    await expect(
      squashCommits(dir, [head], head, 'x')
    ).rejects.toThrow(/cannot contain/)
  })

  it('refuses an empty squash set', async () => {
    const dir = await makeRepo()
    const head = await sha(dir, 'HEAD')
    await expect(squashCommits(dir, [], head, 'x')).rejects.toThrow(
      /at least one/
    )
  })
})