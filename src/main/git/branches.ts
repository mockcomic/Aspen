import type { BranchInfo, BranchList } from '../../shared/models'
import { execGit, GitExecError } from './exec'
import { execGitWithAccountToken, getRemoteUrlNamed } from './sync'
import { getStatus } from './status'

export async function getBranches(repoPath: string): Promise<BranchList> {
  const [forEachRef, remoteRef, status] = await Promise.all([
    execGit(
      [
        'for-each-ref',
        '--format=%(refname:short)\t%(objectname)\t%(upstream:short)\t%(upstream:track)',
        'refs/heads/'
      ],
      { cwd: repoPath, timeoutMs: 15_000 }
    ),
    execGit(
      [
        'for-each-ref',
        '--format=%(refname:short)\t%(objectname)',
        'refs/remotes/'
      ],
      { cwd: repoPath, timeoutMs: 15_000 }
    ),
    getStatus(repoPath)
  ])

  const local = parseLocalRefs(forEachRef.stdout).map(b => ({
    ...b,
    current: b.name === status.branch
  }))

  const remote = parseRefs(remoteRef.stdout)
    .filter(b => !b.name.endsWith('/HEAD') && !b.name.includes(' -> '))
    .map(b => {
      const slash = b.name.indexOf('/')
      return {
        name: b.name.slice(slash + 1),
        head: b.head,
        current: false,
        remote: b.name.slice(0, slash)
      }
    })
    .filter(b => b.remote.length > 0 && b.name.length > 0)

  sortBranches(local)
  sortBranches(remote)

  const canCompare =
    !status.detached &&
    status.branch !== '(detached)' &&
    status.oid.length > 0 &&
    status.oid !== '(unborn)'

  const withDivergence = async (b: BranchInfo, ref: string, i: number) => {
    if (!canCompare || b.current || i >= DIVERGENCE_LIMIT) return b
    const div = await divergenceVsHead(repoPath, ref)
    return div === null ? b : { ...b, ahead: div.ahead, behind: div.behind }
  }

  const jobs: Array<() => Promise<BranchInfo>> = []
  local.forEach((b, i) =>
    jobs.push(() => withDivergence(b, `refs/heads/${b.name}`, i))
  )
  remote.forEach((b, i) =>
    jobs.push(() => withDivergence(b, `refs/remotes/${b.remote}/${b.name}`, i))
  )
  const done = await mapBounded(jobs, 8)
  const localDiv = done.slice(0, local.length)
  const remoteDiv = done.slice(local.length)

  return { local: localDiv, remote: remoteDiv }
}

async function mapBounded<T>(
  jobs: ReadonlyArray<() => Promise<T>>,
  limit: number
): Promise<T[]> {
  const out = new Array<T>(jobs.length)
  let next = 0
  const workers = Array.from(
    { length: Math.min(limit, jobs.length) },
    async () => {
      while (next < jobs.length) {
        const i = next++
        out[i] = await jobs[i]()
      }
    }
  )
  await Promise.all(workers)
  return out
}

const DIVERGENCE_LIMIT = 250

async function divergenceVsHead(
  repoPath: string,
  branchRef: string
): Promise<{ ahead: number; behind: number } | null> {
  try {
    const r = await execGit(
      ['rev-list', '--left-right', '--count', `${branchRef}...HEAD`],
      { cwd: repoPath, timeoutMs: 10_000 }
    )
    return parseDivergence(r.stdout)
  } catch {
    return null
  }
}

export function parseDivergence(
  output: string
): { ahead: number; behind: number } | null {
  const m = output.trim().match(/^(\d+)[ \t]+(\d+)$/)
  if (m === null) return null
  return { ahead: parseInt(m[1], 10), behind: parseInt(m[2], 10) }
}

export function parseUpstreamTrack(
  track: string
): { ahead: number; behind: number } | null {
  const t = track.trim()
  if (!t.startsWith('[') || !t.endsWith(']')) return null
  const inner = t.slice(1, -1).trim()
  if (inner === 'gone') return null
  const ahead = inner.match(/ahead (\d+)/)
  const behind = inner.match(/behind (\d+)/)
  if (ahead === null && behind === null) return null
  return {
    ahead: ahead !== null ? parseInt(ahead[1], 10) : 0,
    behind: behind !== null ? parseInt(behind[1], 10) : 0
  }
}

export function isUpstreamGone(track: string): boolean {
  return track.trim() === '[gone]'
}

interface ParsedLocalRef {
  name: string
  head: string
  current: boolean
  upstream?: string
  upstreamAhead?: number
  upstreamBehind?: number
  upstreamGone?: boolean
}

function parseLocalRefs(output: string): ParsedLocalRef[] {
  return output
    .split('\n')
    .filter(l => l.trim().length > 0)
    .map(line => {
      const [name, head, upstream, track] = line.split('\t')
      const ref: ParsedLocalRef = { name: name ?? '', head: head ?? '', current: false }
      if (upstream !== undefined && upstream.length > 0) {
        ref.upstream = upstream
        const ab = parseUpstreamTrack(track ?? '')
        if (ab !== null) {
          ref.upstreamAhead = ab.ahead
          ref.upstreamBehind = ab.behind
        }
        if (isUpstreamGone(track ?? '')) ref.upstreamGone = true
      }
      return ref
    })
    .filter(b => b.name.length > 0)
}

function parseRefs(output: string): BranchInfo[] {
  return output
    .split('\n')
    .filter(l => l.trim().length > 0)
    .map(line => {
      const [name, head] = line.split('\t')
      return { name: name ?? '', head: head ?? '', current: false }
    })
    .filter(b => b.name.length > 0)
}

function sortBranches(branches: BranchInfo[]): void {
  branches.sort((a, b) => {
    if (a.current !== b.current) return a.current ? -1 : 1
    return a.name.localeCompare(b.name)
  })
}

export async function checkoutBranch(
  repoPath: string,
  name: string,
  fromRemote?: string,
  force = false
): Promise<void> {
  const forceFlag = force ? ['-f'] : []
  if (fromRemote !== undefined && fromRemote.length > 0) {
    const ref = `${fromRemote}/${name}`
    let localExists = false
    try {
      await execGit(
        ['rev-parse', '--verify', '--quiet', '--end-of-options', `refs/heads/${name}`],
        { cwd: repoPath, timeoutMs: 10_000 }
      )
      localExists = true
    } catch (err) {
      if (!(err instanceof GitExecError)) throw err
    }
    if (localExists) {
      await execGit(['checkout', ...forceFlag, '--end-of-options', name], {
        cwd: repoPath,
        timeoutMs: 30_000
      })
      return
    }
    await execGit(
      ['checkout', ...forceFlag, '-b', name, '--track', '--end-of-options', ref],
      { cwd: repoPath, timeoutMs: 30_000 }
    )
    return
  }
  await execGit(['checkout', ...forceFlag, '--end-of-options', name], {
    cwd: repoPath,
    timeoutMs: 30_000
  })
}

export async function mergeBranch(
  repoPath: string,
  name: string,
  fromRemote?: string
): Promise<string> {
  const status = await getStatus(repoPath)
  if (status.detached || status.branch === '(detached)') {
    throw new Error(
      'Cannot merge while on a detached HEAD — check out a branch first.'
    )
  }
  const { merge, rebase, cherryPick, revert } = status.inProgress
  if (merge || rebase || cherryPick || revert) {
    throw new Error(
      'Finish or abort the current merge/rebase before starting another.'
    )
  }
  if (status.files.length > 0) {
    throw new Error('Commit or stash your local changes before merging.')
  }
  const trimmed = name.trim()
  if (trimmed.length === 0) {
    throw new Error('Pick a branch to merge first.')
  }
  const ref =
    fromRemote !== undefined && fromRemote.length > 0
      ? `${fromRemote}/${trimmed}`
      : trimmed
  if (ref === status.branch) {
    throw new Error(`"${trimmed}" is already the branch you are on.`)
  }
  try {
    const r = await execGit(['merge', '--no-edit', '--', ref], {
      cwd: repoPath,
      timeoutMs: 120_000
    })
    return (r.stdout + r.stderr).trim()
  } catch (err) {
    if (err instanceof GitExecError && err.result.exitCode === 1) {
      const after = await getStatus(repoPath)
      if (after.inProgress.merge) {
        throw new Error(
          `Merge conflict — "${ref}" needs conflict resolution:\n` +
            (err.result.stdout + err.result.stderr).trim()
        )
      }
    }
    throw err
  }
}

export async function createBranch(
  repoPath: string,
  name: string,
  startPoint?: string
): Promise<void> {
  const trimmed = name.trim()
  if (trimmed.length === 0) {
    throw new Error('Branch name cannot be empty.')
  }
  if (trimmed.startsWith('-')) {
    throw new Error('Branch names cannot start with "-".')
  }
  const args = ['checkout', '-b', trimmed, '--end-of-options']
  const base = startPoint?.trim()
  if (base !== undefined && base.length > 0) args.push(base)
  else args.pop()
  await execGit(args, { cwd: repoPath, timeoutMs: 20_000 })
}

export async function deleteBranch(
  repoPath: string,
  name: string,
  force: boolean
): Promise<void> {
  const status = await getStatus(repoPath)
  if (status.branch === name) {
    throw new Error(`Switch to another branch before deleting "${name}".`)
  }
  await execGit(['branch', force ? '-D' : '-d', '--', name], {
    cwd: repoPath,
    timeoutMs: 20_000
  })
}

export async function renameBranch(
  repoPath: string,
  oldName: string,
  newName: string
): Promise<void> {
  const trimmed = newName.trim()
  if (trimmed.length === 0) {
    throw new Error('Branch name cannot be empty.')
  }
  if (trimmed.startsWith('-')) {
    throw new Error('Branch names cannot start with "-".')
  }
  if (trimmed === oldName) return
  await execGit(['branch', '-m', '--', oldName, trimmed], {
    cwd: repoPath,
    timeoutMs: 20_000
  })
}

export async function deleteRemoteBranch(
  repoPath: string,
  remote: string,
  name: string
): Promise<void> {
  // The named remote's own URL decides which account token fits — deleting a
  // branch on `upstream` must not authenticate as the origin's account.
  await execGitWithAccountToken(
    ['push', remote, '--delete', name],
    { cwd: repoPath, timeoutMs: 120_000 },
    await getRemoteUrlNamed(repoPath, remote)
  )
}
