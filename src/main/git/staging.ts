import { existsSync } from 'fs'
import { rm } from 'fs/promises'
import { join } from 'path'
import { execGit, GitExecError } from './exec'
import { safeJoin } from './repo-path'
import { getStatus } from './status'

const STALE_PATHSPEC = /pathspec '(.+)' did not match any files/g
const IGNORED_HEADER = 'The following paths are ignored by one of your .gitignore files:'

function refusedPaths(stderr: string, remaining: ReadonlyArray<string>): string[] {
  const refused = new Set<string>()
  for (const m of stderr.matchAll(STALE_PATHSPEC)) {
    if (remaining.includes(m[1])) refused.add(m[1])
  }
  const lines = stderr.split(/\r?\n/)
  const header = lines.indexOf(IGNORED_HEADER)
  if (header >= 0) {
    const listed: string[] = []
    for (let i = header + 1; i < lines.length; i++) {
      const line = lines[i].trim()
      if (line.length === 0 || line.startsWith('hint:')) break
      listed.push(line)
    }
    for (const p of remaining) {
      // git lists refused paths verbatim, but collapses files under an
      // ignored directory into the directory name itself (e.g. every
      // "cache/x" file refused as just "cache"), so accept a listed entry
      // in either direction of the path hierarchy.
      if (listed.includes(p) || listed.some(l => l.startsWith(`${p}/`) || p.startsWith(`${l}/`))) {
        refused.add(p)
      }
    }
  }
  return [...refused]
}

export async function addPaths(
  repoPath: string,
  paths: ReadonlyArray<string>
): Promise<void> {
  if (paths.length === 0) return
  const inIndex = new Set(
    (
      await execGit(['ls-files', '--end-of-options', ...paths], {
        cwd: repoPath,
        timeoutMs: 10_000
      })
    )
      .stdout.split('\n')
      .map(line => line.replace(/\r$/, ''))
      .filter(line => line.length > 0)
  )
  let remaining = paths.filter(
    p => inIndex.has(p) || existsSync(join(repoPath, ...p.split('/')))
  )
  while (remaining.length > 0) {
    try {
      await execGit(['add', '-A', '--end-of-options', ...remaining], {
        cwd: repoPath,
        timeoutMs: 20_000,
        env: { LC_ALL: 'C' }
      })
      return
    } catch (err) {
      if (!(err instanceof GitExecError)) throw err
      const refused = refusedPaths(err.result.stderr, remaining)
      if (refused.length === 0) throw err
      remaining = remaining.filter(p => !refused.includes(p))
    }
  }
}

export async function stagePaths(
  repoPath: string,
  paths: ReadonlyArray<string>
): Promise<void> {
  await addPaths(repoPath, paths)
}
export async function unstagePaths(
  repoPath: string,
  paths: ReadonlyArray<string>
): Promise<void> {
  if (paths.length === 0) return
  await execGit(['reset', '-q', '--', ...paths], {
    cwd: repoPath,
    timeoutMs: 20_000
  })
}

export async function discardPaths(
  repoPath: string,
  paths: ReadonlyArray<string>
): Promise<void> {
  if (paths.length === 0) return

  const status = await getStatus(repoPath)
  const byPath = new Map(status.files.map(f => [f.path, f]))

  const tracked: string[] = []
  const removed: string[] = []

  for (const p of paths) {
    const entry = byPath.get(p)
    if (entry === undefined) continue
    if (entry.untracked || (entry.indexCode === 'A' && entry.worktreeCode === '.')) {
      removed.push(p)
    } else {
      tracked.push(p)
      if (entry.oldPath !== undefined) tracked.push(entry.oldPath)
    }
  }

  if (tracked.length > 0) {
    await execGit(
      [
        'restore',
        '--source=HEAD',
        '--staged',
        '--worktree',
        '--end-of-options',
        ...tracked
      ],
      { cwd: repoPath, timeoutMs: 30_000 }
    ).catch(async (err: unknown) => {
      if (err instanceof GitExecError) {
        await execGit(['reset', '-q', '--', ...tracked], {
          cwd: repoPath,
          timeoutMs: 20_000
        })
        removed.push(...tracked)
      } else {
        throw err
      }
    })
  }

  for (const p of removed) {
    await execGit(['reset', '-q', '--', p], {
      cwd: repoPath,
      timeoutMs: 20_000
    }).catch(() => undefined)
    await rm(safeJoin(repoPath, p), { force: true, recursive: false })
  }
}

export async function resolveConflict(
  repoPath: string,
  path: string,
  side: 'ours' | 'theirs' | 'resolved'
): Promise<void> {
  if (side === 'ours' || side === 'theirs') {
    await execGit(
      ['checkout', `--${side}`, '--', path],
      { cwd: repoPath, timeoutMs: 20_000 }
    )
  }
  await execGit(['add', '-A', '--end-of-options', path], {
    cwd: repoPath,
    timeoutMs: 20_000
  })
}

export async function getConflictStages(
  repoPath: string,
  path: string
): Promise<Set<number>> {
  const result = await execGit(
    ['ls-files', '--unmerged', '--end-of-options', path],
    { cwd: repoPath, timeoutMs: 10_000 }
  )
  const stages = new Set<number>()
  for (const line of result.stdout.split('\n')) {
    const meta = line.split('\t')[0]
    if (meta === undefined) continue
    const parts = meta.trim().split(/\s+/)
    const stage = Number(parts[parts.length - 1])
    if (stage === 1 || stage === 2 || stage === 3) stages.add(stage)
  }
  return stages
}
