import { existsSync } from 'fs'
import type {
  FileStatus,
  FileStatusKind,
  RepositoryStatus,
  WorkflowState
} from '../../shared/models'
import { execGit } from './exec'
import {
  parsePorcelainStatus,
  type PorcelainEntry,
  type PorcelainHeader
} from './porcelain'

export async function getStatus(
  repoPath: string,
  signal?: AbortSignal
): Promise<RepositoryStatus> {
  const result = await execGit(
    [
      '--no-optional-locks',
      'status',
      '--branch',
      '--porcelain=2',
      '-z',
      '--untracked-files=all'
    ],
    { cwd: repoPath, successExitCodes: new Set([0, 128]), timeoutMs: 20_000, signal }
  )

  if (result.exitCode === 128 && result.stdout.trim().length === 0 && result.stderr.trim().length > 0) {
    throw new Error(result.stderr.trim().split(/\r?\n/)[0])
  }

  const { header, entries } = parsePorcelainStatus(result.stdout)
  const files = entries.map(toFileStatus)
  const conflictCount = files.filter(f => f.kind === 'conflicted').length

  return {
    branch: header.branch,
    oid: header.oid,
    upstream: header.upstream,
    ahead: header.ahead,
    behind: header.behind,
    upstreamGone: await upstreamGone(repoPath, header, signal),
    detached: header.detached,
    files,
    conflictCount,
    inProgress: await detectInProgress(repoPath, signal)
  }
}

async function upstreamGone(
  repoPath: string,
  header: PorcelainHeader,
  signal?: AbortSignal
): Promise<boolean> {
  if (header.upstream === undefined || header.upstream.length === 0) return false
  if (header.ahead !== 0 || header.behind !== 0) return false
  const probe = await execGit(
    ['--no-optional-locks', 'rev-parse', '--verify', '--quiet', '--end-of-options', header.upstream],
    {
      cwd: repoPath,
      successExitCodes: new Set([0, 1]),
      timeoutMs: 10_000,
      signal
    }
  )
  return probe.exitCode !== 0
}

export function toFileStatus(entry: PorcelainEntry): FileStatus {
  return {
    path: entry.path,
    oldPath: entry.oldPath,
    indexCode: entry.indexCode,
    worktreeCode: entry.worktreeCode,
    kind: classify(entry),
    staged: !entry.untracked && entry.indexCode !== '.',
    hasWorktreeChanges: entry.untracked || entry.worktreeCode !== '.',
    untracked: entry.untracked
  }
}

function classify(entry: PorcelainEntry): FileStatusKind {
  const x = entry.indexCode
  const y = entry.worktreeCode

  if (entry.untracked) return 'new'
  if (entry.unmerged === true || x === 'U' || y === 'U') return 'conflicted'
  if (x === 'R') return 'renamed'
  if (x === 'C') return 'copied'
  if (x === 'D' || y === 'D') return 'deleted'
  if (x === 'A') return 'new'
  if (x === 'T' || y === 'T') return 'type-changed'
  if (x === 'M' || y === 'M') return 'modified'
  return 'modified'
}

export function detectWorkflows(present: ReadonlySet<string>): WorkflowState {
  const rebase =
    present.has('rebase-merge') || present.has('rebase-apply')
  return {
    merge: present.has('MERGE_HEAD'),
    rebase,
    revert: present.has('REVERT_HEAD'),
    cherryPick: present.has('CHERRY_PICK_HEAD') && !present.has('REVERT_HEAD')
  }
}

async function detectInProgress(
  repoPath: string,
  signal?: AbortSignal
): Promise<WorkflowState> {
  const gitDir = await resolveGitDir(repoPath, signal)
  const present = new Set<string>()
  for (const probe of [
    'MERGE_HEAD',
    'CHERRY_PICK_HEAD',
    'REVERT_HEAD',
    'rebase-merge',
    'rebase-apply'
  ]) {
    if (existsSync(`${gitDir}/${probe}`)) present.add(probe)
  }
  return detectWorkflows(present)
}

async function resolveGitDir(
  repoPath: string,
  signal?: AbortSignal
): Promise<string> {
  try {
    const result = await execGit(['rev-parse', '--absolute-git-dir'], {
      cwd: repoPath,
      timeoutMs: 10_000,
      signal
    })
    const dir = result.stdout.trim()
    if (dir.length > 0) return dir.replace(/\\/g, '/').replace(/\/+$/, '')
  } catch {
  }
  return `${repoPath.replace(/\\/g, '/').replace(/\/+$/, '')}/.git`
}
