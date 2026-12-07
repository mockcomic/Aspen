import type {
  ResetMode,
  UncommittedChangesStrategy,
  WorktreeInfo
} from '../../shared/models'
import {
  NO_ORIGIN_MESSAGE,
  PUSH_NEEDS_FORK_MESSAGE,
  isPushPermissionDenied
} from '../../shared/push-rejection'
import { execGit, GitExecError } from './exec'
import { execGitWithTokenRetry, getRemoteUrl } from './sync'
import { mergeBranch } from './branches'
import { getStatus } from './status'

/**
 * Guards shared by every branch-mutating verb: no detached HEAD, no operation
 * already in flight, no uncommitted changes that git would trip over.
 */
async function guardBranchOp(repoPath: string, verb: string): Promise<string> {
  const status = await getStatus(repoPath)
  if (status.detached || status.branch.length === 0) {
    throw new Error(
      `Cannot ${verb} while on a detached HEAD — check out a branch first.`
    )
  }
  const { merge, rebase, cherryPick, revert } = status.inProgress
  if (merge || rebase || cherryPick || revert) {
    throw new Error(
      `Finish or abort the current merge/rebase/cherry-pick/revert before ${verb}.`
    )
  }
  if (status.files.length > 0) {
    throw new Error(
      `Commit or stash your local changes before ${verb}.`
    )
  }
  return status.branch
}

function conflictMessage(kind: string, ref: string, err: GitExecError): Error {
  const output = (err.result.stdout + err.result.stderr).trim()
  return new Error(
    `${kind} conflict — "${ref}" needs attention:\n${output}`
  )
}

// ---------------------------------------------------------------------------
// Push / update-from / squash-merge / rebase
// ---------------------------------------------------------------------------

/**
 * Force-pushes the current branch with `--force-with-lease` so a remote that
 * moved ahead is still protected — the same lease GitHub Desktop's force push
 * uses.
 */
export async function forcePush(repoPath: string): Promise<string> {
  const status = await getStatus(repoPath)
  if (status.detached || status.branch.length === 0) {
    throw new Error('Cannot push while on a detached HEAD.')
  }
  const remoteUrl = await getRemoteUrl(repoPath)
  if (remoteUrl === null) throw new Error(NO_ORIGIN_MESSAGE)

  let hasUpstream = false
  try {
    const r = await execGit(
      ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'],
      { cwd: repoPath, timeoutMs: 10_000 }
    )
    hasUpstream = r.stdout.trim().length > 0
  } catch (err) {
    if (!(err instanceof GitExecError)) throw err
  }

  const args = hasUpstream
    ? ['push', '--force-with-lease']
    : ['push', '--force-with-lease', '--set-upstream', 'origin', status.branch]

  try {
    const r = await execGitWithTokenRetry(
      args,
      { cwd: repoPath, timeoutMs: 120_000 },
      remoteUrl
    )
    return (r.stderr + r.stdout).trim()
  } catch (err) {
    if (
      err instanceof GitExecError &&
      isPushPermissionDenied(`${err.result.stderr}\n${err.result.stdout}`)
    ) {
      throw new Error(PUSH_NEEDS_FORK_MESSAGE)
    }
    throw err
  }
}

/**
 * Resolves the repository's contribution target (default branch): the
 * `origin/HEAD` symbolic ref when set, otherwise the first existing
 * `origin/main` / `origin/master`.
 */
export async function defaultBranchName(repoPath: string): Promise<string | null> {
  try {
    const r = await execGit(
      ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'],
      { cwd: repoPath, timeoutMs: 10_000 }
    )
    const short = r.stdout.trim()
    if (short.startsWith('origin/')) return short.slice('origin/'.length)
  } catch (err) {
    if (!(err instanceof GitExecError)) throw err
  }
  for (const candidate of ['main', 'master']) {
    try {
      await execGit(
        ['rev-parse', '--verify', '--quiet', `--end-of-options`, `refs/remotes/origin/${candidate}`],
        { cwd: repoPath, timeoutMs: 10_000 }
      )
      return candidate
    } catch (err) {
      if (!(err instanceof GitExecError)) throw err
    }
  }
  return null
}

/**
 * "Update from <default branch>" — merges the contribution target into the
 * current branch, exactly what the branch-menu verb does in GitHub Desktop.
 */
export async function updateFromDefaultBranch(repoPath: string): Promise<string> {
  const current = await guardBranchOp(repoPath, 'update from the default branch')
  const target = await defaultBranchName(repoPath)
  if (target === null) {
    throw new Error(
      'Could not determine the default branch — no origin/HEAD and no origin/main or origin/master. Fetch first, or merge a branch manually.'
    )
  }
  if (target === current) {
    throw new Error(`"${current}" is already the default branch you are on.`)
  }
  return await mergeBranch(repoPath, target)
}

/**
 * `git merge --squash` — folds the branch's changes into the working tree
 * without committing, ready for a single squashed commit.
 */
export async function squashMergeBranch(
  repoPath: string,
  name: string,
  fromRemote?: string
): Promise<string> {
  const current = await guardBranchOp(repoPath, 'squash-merge')
  const trimmed = name.trim()
  if (trimmed.length === 0) throw new Error('Pick a branch to squash-merge first.')
  const ref =
    fromRemote !== undefined && fromRemote.length > 0
      ? `${fromRemote}/${trimmed}`
      : trimmed
  if (ref === current) {
    throw new Error(`"${trimmed}" is already the branch you are on.`)
  }
  try {
    const r = await execGit(['merge', '--squash', '--', ref], {
      cwd: repoPath,
      timeoutMs: 120_000
    })
    return (r.stdout + r.stderr).trim()
  } catch (err) {
    if (err instanceof GitExecError && err.result.exitCode === 1) {
      const after = await getStatus(repoPath)
      if (after.inProgress.merge) {
        throw conflictMessage('Squash-merge', ref, err)
      }
    }
    throw err
  }
}

/**
 * "Rebase current branch…" — rebases the current branch onto the given one.
 * Continue/abort reuse the existing merge/rebase workflow surfaces.
 */
export async function rebaseBranch(
  repoPath: string,
  name: string,
  fromRemote?: string
): Promise<string> {
  const current = await guardBranchOp(repoPath, 'rebase')
  const trimmed = name.trim()
  if (trimmed.length === 0) throw new Error('Pick a branch to rebase onto first.')
  const ref =
    fromRemote !== undefined && fromRemote.length > 0
      ? `${fromRemote}/${trimmed}`
      : trimmed
  if (ref === current) {
    throw new Error(`"${trimmed}" is already the branch you are on.`)
  }
  try {
    const r = await execGit(['rebase', ref], {
      cwd: repoPath,
      timeoutMs: 300_000
    })
    return (r.stdout + r.stderr).trim()
  } catch (err) {
    if (err instanceof GitExecError && err.result.exitCode === 1) {
      const after = await getStatus(repoPath)
      if (after.inProgress.rebase) {
        throw conflictMessage('Rebase', ref, err)
      }
    }
    throw err
  }
}

// ---------------------------------------------------------------------------
// Checkout commit / reset / cherry-pick
// ---------------------------------------------------------------------------

async function verifyCommit(repoPath: string, sha: string): Promise<string> {
  const trimmed = sha.trim()
  if (trimmed.length === 0) throw new Error('Pick a commit first.')
  try {
    await execGit(
      ['rev-parse', '--verify', '--end-of-options', `${trimmed}^{commit}`],
      { cwd: repoPath, timeoutMs: 10_000 }
    )
    return trimmed
  } catch (err) {
    if (err instanceof GitExecError) {
      throw new Error(`"${trimmed}" is not a commit in this repository.`)
    }
    throw err
  }
}

async function hasUncommittedChanges(repoPath: string): Promise<boolean> {
  const status = await getStatus(repoPath)
  return status.files.length > 0
}

/**
 * Checks out a commit (detached HEAD), handling uncommitted changes the way
 * GitHub Desktop's checkout strategies do:
 *
 * - `stash-on-current-branch`: stash everything first, then check out.
 * - `move-to-new-branch`: try the plain checkout; if local changes would be
 *   overwritten, stash, check out, and pop the stash back.
 * - `ignore`: plain checkout (git refuses if it would lose changes).
 */
export async function checkoutCommit(
  repoPath: string,
  sha: string,
  strategy: UncommittedChangesStrategy
): Promise<string> {
  const commit = await verifyCommit(repoPath, sha)
  const dirty = await hasUncommittedChanges(repoPath)

  if (dirty && strategy === 'stash-on-current-branch') {
    const label = `Aspen: before checkout ${commit.slice(0, 7)}`
    await execGit(['stash', 'push', '--include-untracked', '-m', label], {
      cwd: repoPath,
      timeoutMs: 60_000
    })
  }

  if (dirty && strategy === 'move-to-new-branch') {
    try {
      const r = await execGit(['checkout', commit], {
        cwd: repoPath,
        timeoutMs: 60_000
      })
      return (r.stdout + r.stderr).trim()
    } catch (err) {
      if (!(err instanceof GitExecError)) throw err
      const label = `Aspen: transient stash for checkout ${commit.slice(0, 7)}`
      await execGit(['stash', 'push', '--include-untracked', '-m', label], {
        cwd: repoPath,
        timeoutMs: 60_000
      })
      const r = await execGit(['checkout', commit], {
        cwd: repoPath,
        timeoutMs: 60_000
      })
      await execGit(['stash', 'pop'], { cwd: repoPath, timeoutMs: 60_000 })
      return (r.stdout + r.stderr).trim()
    }
  }

  const r = await execGit(['checkout', commit], {
    cwd: repoPath,
    timeoutMs: 60_000
  })
  return (r.stdout + r.stderr).trim()
}

/**
 * "Reset to commit…" — soft / mixed / hard reset onto a commit.
 */
export async function resetToCommit(
  repoPath: string,
  sha: string,
  mode: ResetMode
): Promise<void> {
  const commit = await verifyCommit(repoPath, sha)
  const args =
    mode === 'hard'
      ? ['reset', '--hard', commit]
      : mode === 'soft'
        ? ['reset', '--soft', commit]
        : ['reset', commit]
  await execGit(args, { cwd: repoPath, timeoutMs: 60_000 })
}

/**
 * Cherry-picks several commits in one operation. The shas arrive newest-first
 * (log order); git wants oldest-first, so they are reversed. Conflicts land
 * in the cherry-pick workflow state (Continue/Abort banners already exist).
 */
export async function cherryPickCommits(
  repoPath: string,
  shas: ReadonlyArray<string>
): Promise<string> {
  if (shas.length === 0) throw new Error('Pick at least one commit to cherry-pick.')
  const status = await getStatus(repoPath)
  if (status.detached || status.branch.length === 0) {
    throw new Error('Cannot cherry-pick while on a detached HEAD.')
  }
  const { merge, rebase, cherryPick, revert } = status.inProgress
  if (merge || rebase || cherryPick || revert) {
    throw new Error(
      'Finish or abort the current merge/rebase/cherry-pick/revert first.'
    )
  }
  if (status.files.length > 0) {
    throw new Error('Commit or stash your local changes before cherry-picking.')
  }

  const verified: string[] = []
  for (const sha of [...shas].reverse()) {
    verified.push(await verifyCommit(repoPath, sha))
  }

  try {
    const r = await execGit(['cherry-pick', ...verified], {
      cwd: repoPath,
      timeoutMs: 300_000
    })
    return (r.stdout + r.stderr).trim()
  } catch (err) {
    if (err instanceof GitExecError && err.result.exitCode === 1) {
      const after = await getStatus(repoPath)
      if (after.inProgress.cherryPick) {
        throw conflictMessage('Cherry-pick', verified.join(', '), err)
      }
    }
    throw err
  }
}

// ---------------------------------------------------------------------------
// Worktrees
// ---------------------------------------------------------------------------

/**
 * Parses `git worktree list --porcelain` output: blocks separated by a blank
 * (double NUL in -z mode; the porcelain text form separates blocks with a
 * blank line), fields one per line.
 */
export function parseWorktreePorcelain(output: string): WorktreeInfo[] {
  const text = output.replace(/\r\n/g, '\n')
  const blocks = text.split(/\n\s*\n/).filter(b => b.trim().length > 0)
  return blocks.map((block, index) => {
    let path = ''
    let head = ''
    let branch: string | null = null
    let detached = false
    let locked = false
    let prunable = false
    let bare = false
    for (const line of block.split('\n')) {
      if (line.startsWith('worktree ')) path = line.slice('worktree '.length).trim()
      else if (line.startsWith('HEAD ')) head = line.slice('HEAD '.length).trim()
      else if (line.startsWith('branch ')) {
        const ref = line.slice('branch '.length).trim()
        branch = ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : ref
      } else if (line === 'detached') detached = true
      else if (line.startsWith('locked')) locked = true
      else if (line.startsWith('prunable')) prunable = true
      else if (line === 'bare') bare = true
    }
    return {
      path,
      head,
      branch,
      detached,
      locked,
      prunable,
      bare,
      isMain: index === 0
    }
  }).filter(w => w.path.length > 0)
}

export async function listWorktrees(repoPath: string): Promise<WorktreeInfo[]> {
  const r = await execGit(['worktree', 'list', '--porcelain'], {
    cwd: repoPath,
    timeoutMs: 15_000
  })
  return parseWorktreePorcelain(r.stdout)
}

/**
 * Adds a worktree. Either an existing `branch` is checked out there, or a
 * `newBranch` is created from `startPoint` (defaults to the current HEAD).
 */
export async function createWorktree(
  repoPath: string,
  path: string,
  branch?: string,
  newBranch?: string,
  startPoint?: string
): Promise<string> {
  const dest = path.trim()
  if (dest.length === 0) throw new Error('Choose where the worktree folder should live.')
  const args = ['worktree', 'add']
  const existing = branch?.trim()
  const created = newBranch?.trim()
  if (created !== undefined && created.length > 0) {
    args.push('-b', created)
    args.push(dest)
    const base = startPoint?.trim()
    if (base !== undefined && base.length > 0) args.push(base)
  } else if (existing !== undefined && existing.length > 0) {
    args.push(dest, existing)
  } else {
    args.push(dest)
  }
  const r = await execGit(args, { cwd: repoPath, timeoutMs: 120_000 })
  return (r.stdout + r.stderr).trim()
}

export async function deleteWorktree(
  repoPath: string,
  path: string,
  force = false
): Promise<void> {
  const target = path.trim()
  if (target.length === 0) throw new Error('Pick a worktree to remove.')
  const args = ['worktree', 'remove']
  if (force) args.push('--force')
  args.push(target)
  await execGit(args, { cwd: repoPath, timeoutMs: 60_000 })
}

export async function moveWorktree(
  repoPath: string,
  path: string,
  newPath: string
): Promise<void> {
  const from = path.trim()
  const to = newPath.trim()
  if (from.length === 0 || to.length === 0) {
    throw new Error('Pick the worktree and its new location.')
  }
  await execGit(['worktree', 'move', from, to], {
    cwd: repoPath,
    timeoutMs: 120_000
  })
}