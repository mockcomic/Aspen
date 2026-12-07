import type { CommitInfo, CompareResult } from '../../shared/models'
import { execGit, GitExecError } from './exec'
import { getLogInRange } from './log'

const LIST_CAP = 100

/**
 * "Compare to branch…" — the read-only comparison GitHub Desktop shows before
 * merging: how far the branches diverged, which commits live on each side,
 * and whether a merge would conflict (via `git merge-tree --write-tree`,
 * which never touches the index or working tree).
 */
export async function compareBranches(
  repoPath: string,
  base: string
): Promise<CompareResult> {
  const trimmed = base.trim()
  if (trimmed.length === 0) {
    throw new Error('Pick a branch to compare against.')
  }

  // Fail early with a friendly message when the ref does not exist.
  const verify = await execGit(
    ['rev-parse', '--verify', '--quiet', '--end-of-options', `${trimmed}^{commit}`],
    {
      cwd: repoPath,
      successExitCodes: new Set([0, 1, 128]),
      timeoutMs: 15_000
    }
  )
  if (verify.exitCode !== 0) {
    throw new Error(`"${trimmed}" is not a branch or commit in this repository.`)
  }

  const counts = await execGit(
    ['rev-list', '--left-right', '--count', `HEAD...${trimmed}`],
    { cwd: repoPath, timeoutMs: 30_000 }
  )
  const [aheadRaw, behindRaw] = counts.stdout.trim().split(/\s+/)
  const ahead = Number.parseInt(aheadRaw ?? '0', 10)
  const behind = Number.parseInt(behindRaw ?? '0', 10)

  const [headCommits, baseCommits] = await Promise.all([
    getLogInRange(repoPath, [`${trimmed}..HEAD`], LIST_CAP),
    getLogInRange(repoPath, [`HEAD..${trimmed}`], LIST_CAP)
  ])

  let mergeable: CompareResult['mergeable'] = 'unknown'
  try {
    await execGit(['merge-tree', '--write-tree', 'HEAD', trimmed], {
      cwd: repoPath,
      timeoutMs: 30_000
    })
    mergeable = 'clean'
  } catch (err) {
    if (err instanceof GitExecError && err.result.exitCode === 1) {
      mergeable = 'conflicts'
    }
    // Any other failure (e.g. a git older than merge-tree --write-tree)
    // leaves the badge at "unknown" — the counts above are still correct.
  }

  const head: ReadonlyArray<CommitInfo> = headCommits
  const baseSide: ReadonlyArray<CommitInfo> = baseCommits
  return {
    ahead: Number.isFinite(ahead) ? ahead : 0,
    behind: Number.isFinite(behind) ? behind : 0,
    headCommits: head,
    baseCommits: baseSide,
    mergeable
  }
}