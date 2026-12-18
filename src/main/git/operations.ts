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
  return await mergeBranch(repoPath, target, 'origin')
}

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
    const r = await execGit(['rebase', '--', ref], {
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
      const r = await execGit(['checkout', '--end-of-options', commit], {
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
      const r = await execGit(['checkout', '--end-of-options', commit], {
        cwd: repoPath,
        timeoutMs: 60_000
      })
      await execGit(['stash', 'pop'], { cwd: repoPath, timeoutMs: 60_000 })
      return (r.stdout + r.stderr).trim()
    }
  }

  const r = await execGit(['checkout', '--end-of-options', commit], {
    cwd: repoPath,
    timeoutMs: 60_000
  })
  return (r.stdout + r.stderr).trim()
}

export async function resetToCommit(
  repoPath: string,
  sha: string,
  mode: ResetMode
): Promise<void> {
  const commit = await verifyCommit(repoPath, sha)
  const args =
    mode === 'hard'
      ? ['reset', '--hard', '--end-of-options', commit]
      : mode === 'soft'
        ? ['reset', '--soft', '--end-of-options', commit]
        : ['reset', '--mixed', '--end-of-options', commit]
  await execGit(args, { cwd: repoPath, timeoutMs: 60_000 })
}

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
    const r = await execGit(['cherry-pick', '--end-of-options', ...verified], {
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