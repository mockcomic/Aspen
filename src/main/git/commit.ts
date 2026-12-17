import { execGit, friendlyGitError, GitExecError } from './exec'
import { getStatus } from './status'
import { addPaths } from './staging'
import { unpushedRange } from './log'

export async function commitPaths(
  repoPath: string,
  summary: string,
  description: string,
  selectedPaths: ReadonlyArray<string>,
  stagedPaths: ReadonlyArray<string> = []
): Promise<string> {
  const trimmed = summary.trim()
  if (trimmed.length === 0) {
    throw new Error('A commit summary is required.')
  }
  if (selectedPaths.length === 0 && stagedPaths.length === 0) {
    throw new Error('Nothing to commit — stage some files or tick at least one.')
  }

  await addPaths(repoPath, selectedPaths)

  const args = ['commit', '-m', trimmed]
  const body = description.trim()
  if (body.length > 0) args.push('-m', body)

  try {
    await execGit(args, { cwd: repoPath, timeoutMs: 30_000 })
  } catch (err) {
    if (
      err instanceof GitExecError &&
      /no changes added to commit|nothing added to commit|nothing to commit/i.test(
        err.result.stderr
      )
    ) {
      throw new Error('Nothing to commit — stage some files or tick at least one.')
    }
    throw err
  }

  return (await execGit(['rev-parse', 'HEAD'], { cwd: repoPath, timeoutMs: 10_000 }))
    .stdout.trim()
}

export async function amendCommit(
  repoPath: string,
  summary: string,
  description: string,
  paths: ReadonlyArray<string>,
  expectedSha?: string
): Promise<string> {
  const trimmed = summary.trim()
  if (trimmed.length === 0) {
    throw new Error('A commit summary is required.')
  }
  const head = await revParseHead(repoPath)
  if (head.length === 0) {
    throw new Error('This repository has no commits yet.')
  }
  if (expectedSha !== undefined && expectedSha.length > 0 && !sameSha(head, expectedSha)) {
    throw new Error(
      'The latest commit has changed since the amend started, so the amendment was cancelled.'
    )
  }

  if (paths.length > 0) {
    await addPaths(repoPath, paths)
  }

  const args = ['commit', '--amend', '--only', '-m', trimmed]
  const body = description.trim()
  if (body.length > 0) args.push('-m', body)
  if (paths.length > 0) args.push('--end-of-options', ...paths)

  await execGit(args, { cwd: repoPath, timeoutMs: 30_000 })

  return (await execGit(['rev-parse', 'HEAD'], { cwd: repoPath, timeoutMs: 10_000 }))
    .stdout.trim()
}

export async function undoLastCommit(
  repoPath: string,
  expectedSha: string
): Promise<string> {
  const head = await revParseHead(repoPath)
  if (head.length === 0) {
    throw new Error('This repository has no commits to undo.')
  }
  if (expectedSha.length > 0 && !sameSha(head, expectedSha)) {
    throw new Error(
      'The latest commit has changed since it was created, so it can no longer be undone.'
    )
  }

  const lineage = await execGit(
    ['rev-list', '--parents', '-n', '1', 'HEAD'],
    { cwd: repoPath, timeoutMs: 10_000 }
  ).catch(() => null)
  const parentShas =
    lineage === null
      ? []
      : lineage.stdout.trim().split(/\s+/).filter(l => l.length > 0).slice(1)
  if (parentShas.length > 1) {
    throw new Error(
      'This is a merge commit; undoing it would flatten the merge. Revert it instead.'
    )
  }
  if (parentShas.length === 0) {
    throw new Error(
      'This is the first commit in the repository; it cannot be undone.'
    )
  }

  await execGit(['reset', '--quiet', '--soft', 'HEAD^'], {
    cwd: repoPath,
    timeoutMs: 30_000
  })
  return head
}

export async function uncommitCommit(
  repoPath: string,
  sha: string
): Promise<void> {
  const head = await revParseHead(repoPath)
  if (head.length === 0) {
    throw new Error('This repository has no commits to undo.')
  }
  const resolved = await execGit(
    ['rev-parse', '--verify', '--quiet', `${sha}^{commit}`],
    { cwd: repoPath, timeoutMs: 10_000 }
  ).catch(() => null)
  if (resolved === null || resolved.stdout.trim().length === 0) {
    throw new Error('That commit no longer exists in this repository.')
  }
  const commitSha = resolved.stdout.trim()

  if (sameSha(head, commitSha)) {
    await undoLastCommit(repoPath, commitSha)
    return
  }

  const inHistory = await execGit(
    ['merge-base', '--is-ancestor', commitSha, 'HEAD'],
    {
      cwd: repoPath,
      timeoutMs: 10_000,
      successExitCodes: new Set([0, 1])
    }
  )
  if (inHistory.exitCode !== 0) {
    throw new Error(
      'This commit is not in the current branch’s history — switch to the branch that contains it first.'
    )
  }

  const lineage = await execGit(
    ['rev-list', '--parents', '-n', '1', commitSha],
    { cwd: repoPath, timeoutMs: 10_000 }
  )
  const parentShas = lineage.stdout
    .trim()
    .split(/\s+/)
    .filter(l => l.length > 0)
    .slice(1)
  if (parentShas.length > 1) {
    throw new Error(
      'This is a merge commit; uncommitting it would flatten the merge. Revert it instead.'
    )
  }
  if (parentShas.length === 0) {
    throw new Error(
      'This is the first commit in the repository; it cannot be undone.'
    )
  }

  const laterMerges = await execGit(
    ['rev-list', '--merges', `${commitSha}..HEAD`],
    { cwd: repoPath, timeoutMs: 15_000 }
  )
  if (laterMerges.stdout.trim().length > 0) {
    throw new Error(
      'A later merge commit is built on this one; uncommitting would flatten the merge. Revert it instead.'
    )
  }

  const status = await getStatus(repoPath)
  const wf = status.inProgress
  if (wf.merge || wf.rebase || wf.cherryPick || wf.revert) {
    throw new Error(
      'Finish the merge, rebase, cherry-pick or revert in progress before uncommitting.'
    )
  }
  if (status.files.length > 0) {
    throw new Error(
      'Commit or stash your local changes before uncommitting an older commit.'
    )
  }

  try {
    await execGit(['rebase', '--onto', `${commitSha}^`, commitSha], {
      cwd: repoPath,
      timeoutMs: 120_000
    })
    await execGit(
      ['cherry-pick', '--no-commit', '--end-of-options', commitSha],
      { cwd: repoPath, timeoutMs: 60_000 }
    )
  } catch (err) {
    await restoreAfterFailedUncommit(repoPath, head)
    throw new Error(
      `Later commits conflict with removing this commit, so it was left in history. (${friendlyGitError(err)})`
    )
  }
}

async function restoreAfterFailedUncommit(
  repoPath: string,
  origHead: string
): Promise<void> {
  const tolerate = {
    cwd: repoPath,
    timeoutMs: 30_000,
    successExitCodes: new Set([0, 128])
  }
  await execGit(['cherry-pick', '--abort'], tolerate).catch(() => undefined)
  await execGit(['rebase', '--abort'], tolerate).catch(() => undefined)
  await execGit(['reset', '--hard', origHead], {
    cwd: repoPath,
    timeoutMs: 30_000
  }).catch(() => undefined)
}

export async function revertCommit(
  repoPath: string,
  sha: string
): Promise<void> {
  const parents = await execGit(['rev-list', '--parents', '-n', '1', sha], {
    cwd: repoPath,
    timeoutMs: 15_000
  })
  const parentCount = parents.stdout.trim().split(/\s+/).filter(l => l.length > 0).length - 1
  if (parentCount > 1) {
    throw new Error(
      'Reverting a merge commit is not supported yet — pick one of its parent commits instead.'
    )
  }
  await execGit(['revert', '--no-edit', '--end-of-options', sha], {
    cwd: repoPath,
    timeoutMs: 60_000
  })
}

export async function cherryPickCommit(
  repoPath: string,
  sha: string
): Promise<void> {
  await execGit(['cherry-pick', '--end-of-options', sha], {
    cwd: repoPath,
    timeoutMs: 60_000
  })
}

async function revParseHead(repoPath: string): Promise<string> {
  try {
    const result = await execGit(['rev-parse', '--verify', 'HEAD'], {
      cwd: repoPath,
      timeoutMs: 10_000
    })
    return result.stdout.trim()
  } catch (err) {
    if (err instanceof GitExecError) return ''
    throw err
  }
}

export async function uncommitAllUnpushed(
  repoPath: string,
  expectedSha: string
): Promise<string[]> {
  const head = await revParseHead(repoPath)
  if (head.length === 0) {
    throw new Error('This repository has no commits to undo.')
  }
  if (expectedSha.length > 0 && !sameSha(head, expectedSha)) {
    throw new Error(
      'History has moved since this list was loaded, so nothing was undone.'
    )
  }

  const range = await unpushedRange(repoPath)
  const walk = await execGit(['rev-list', ...range], {
    cwd: repoPath,
    timeoutMs: 15_000
  })
  const shas = walk.stdout
    .trim()
    .split(/\s+/)
    .filter(s => s.length > 0)
  if (shas.length === 0) return []

  const merges = await execGit(['rev-list', '--merges', ...range], {
    cwd: repoPath,
    timeoutMs: 15_000
  })
  if (merges.stdout.trim().length > 0) {
    throw new Error(
      'The unpushed range contains a merge commit, so the bulk uncommit refuses. Uncommit the rows individually instead.'
    )
  }

  const oldest = shas[shas.length - 1]
  const parent = await execGit(
    ['rev-parse', '--verify', '--quiet', `${oldest}^`],
    { cwd: repoPath, timeoutMs: 10_000 }
  ).catch(() => null)
  const parentSha = parent?.stdout.trim() ?? ''
  if (parentSha.length === 0) {
    throw new Error(
      'The first commit in the repository is unpushed, and it has no parent to reset back to. Undo the rows individually instead.'
    )
  }

  const span = await execGit(
    ['rev-list', '--count', `${parentSha}..HEAD`],
    { cwd: repoPath, timeoutMs: 10_000 }
  )
  if (Number.parseInt(span.stdout.trim(), 10) !== shas.length) {
    throw new Error(
      'The unpushed commits do not form a straight line, so the bulk uncommit refuses. Uncommit the rows individually instead.'
    )
  }

  await execGit(['reset', '--quiet', '--soft', parentSha], {
    cwd: repoPath,
    timeoutMs: 30_000
  })
  return shas
}

function sameSha(head: string, expected: string): boolean {
  const a = head.trim().toLowerCase()
  const b = expected.trim().toLowerCase()
  if (a.length < 7 || b.length < 7) return false
  return a === b || a.startsWith(b) || b.startsWith(a)
}
