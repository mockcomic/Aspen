import type { RemoteRepository } from '../../shared/models'
import { buildTokenAuthEnv, isGitAuthFailure, type GitTokenCredential } from './auth'
import { execGit, GitExecError } from './exec'
import { execGitWithTokenRetry, getRemoteUrl } from './sync'
import {
  pullRequestUrl,
  toWebRepository,
  type PullRequestHead,
  type WebRepository
} from './github-url'
import { getStatus } from './status'


export interface ForkParent {
  readonly fullName: string
  readonly web: WebRepository
}

function sameRepository(a: string | null, b: string | null): boolean {
  const wa = toWebRepository(a)
  const wb = toWebRepository(b)
  return (
    wa !== null &&
    wb !== null &&
    wa.webUrl.toLowerCase() === wb.webUrl.toLowerCase()
  )
}

export async function getRemoteUrlNamed(
  repoPath: string,
  remote: string
): Promise<string | null> {
  try {
    const r = await execGit(['remote', 'get-url', remote], {
      cwd: repoPath,
      timeoutMs: 10_000
    })
    const url = r.stdout.trim()
    return url.length > 0 ? url : null
  } catch (err) {
    if (err instanceof GitExecError) return null
    throw err
  }
}

export async function precheckFork(repoPath: string): Promise<ForkParent> {
  const originUrl = await getRemoteUrl(repoPath)
  const origin = toWebRepository(originUrl)
  if (origin === null) {
    throw new Error(
      'This repository has no GitHub-style origin to fork — add a remote URL first.'
    )
  }
  const upstreamUrl = await getRemoteUrlNamed(repoPath, 'upstream')
  if (upstreamUrl !== null && !sameRepository(upstreamUrl, originUrl)) {
    throw new Error(
      `This repository already has an "upstream" remote pointing at ${upstreamUrl} — ` +
        'the fork flow needs that name free (or pointed at the origin repository itself).'
    )
  }
  const { branch, detached } = await getStatus(repoPath)
  if (detached || branch.length === 0) {
    throw new Error(
      'Check out a branch before forking — the fork flow pushes it to your fork.'
    )
  }
  return { fullName: origin.path, web: origin }
}

export async function retargetToFork(
  repoPath: string,
  fork: RemoteRepository
): Promise<void> {
  const upstreamExists = (await getRemoteUrlNamed(repoPath, 'upstream')) !== null
  try {
    if (upstreamExists) {
      await execGit(['remote', 'remove', 'origin'], {
        cwd: repoPath,
        timeoutMs: 20_000
      })
    } else {
      await execGit(['remote', 'rename', 'origin', 'upstream'], {
        cwd: repoPath,
        timeoutMs: 20_000
      })
    }
    await execGit(['remote', 'add', 'origin', fork.cloneUrl], {
      cwd: repoPath,
      timeoutMs: 20_000
    })
  } catch (err) {
    throw new Error(
      `The fork was created (${fork.webUrl}) but the remotes could not be rewired: ` +
        `${err instanceof Error ? err.message : String(err)}\n` +
        `Finish by hand: set origin to ${fork.cloneUrl} and the parent as upstream — ` +
        'then Push retries.'
    )
  }
}

export async function pushCurrentBranchToFork(
  repoPath: string,
  forkCloneUrl: string,
  credential: GitTokenCredential | null
): Promise<string> {
  const { branch, detached } = await getStatus(repoPath)
  if (detached || branch.length === 0) {
    throw new Error(
      'Cannot push to the fork while on a detached HEAD — check out a branch first.'
    )
  }
  const args = ['push', '--set-upstream', 'origin', branch]
  const options = { cwd: repoPath, timeoutMs: 120_000 }
  const env =
    credential === null ? null : buildTokenAuthEnv(forkCloneUrl, credential)
  let r
  try {
    r = await execGit(args, env === null ? options : { ...options, env })
  } catch (err) {
    if (
      err instanceof GitExecError &&
      isGitAuthFailure(`${err.result.stderr}\n${err.result.stdout}`)
    ) {
      r = await execGitWithTokenRetry(args, options, forkCloneUrl)
    } else if (err instanceof GitExecError) {
      throw new Error(
        `${err.message}\nOrigin now points at your fork — Push retries.`
      )
    } else {
      throw err
    }
  }
  return (r.stderr + r.stdout).trim()
}

async function refExists(repoPath: string, ref: string): Promise<boolean> {
  try {
    await execGit(['show-ref', '--verify', '--quiet', ref], {
      cwd: repoPath,
      timeoutMs: 10_000
    })
    return true
  } catch (err) {
    if (err instanceof GitExecError) return false
    throw err
  }
}

async function defaultBranchOf(
  repoPath: string,
  remote: string,
  remoteUrl: string
): Promise<string> {
  try {
    const r = await execGit(
      ['symbolic-ref', '--short', `refs/remotes/${remote}/HEAD`],
      { cwd: repoPath, timeoutMs: 10_000 }
    )
    const ref = r.stdout.trim()
    const prefix = `${remote}/`
    if (ref.startsWith(prefix) && ref.length > prefix.length) {
      return ref.slice(prefix.length)
    }
  } catch (err) {
    if (!(err instanceof GitExecError)) throw err
  }
  try {
    const r = await execGit(
      ['ls-remote', '--symref', '--end-of-options', remoteUrl, 'HEAD'],
      { cwd: repoPath, timeoutMs: 30_000 }
    )
    const m = /^ref:\s+refs\/heads\/(\S+)\s+HEAD$/m.exec(r.stdout)
    if (m !== null) return m[1]
  } catch (err) {
    if (!(err instanceof GitExecError)) throw err
  }
  throw new Error(
    `Could not determine ${remote}'s default branch — run Fetch and try again.`
  )
}

export async function pullRequestUrlFor(repoPath: string): Promise<string> {
  const { branch, detached } = await getStatus(repoPath)
  if (detached || branch.length === 0) {
    throw new Error(
      'Check out a branch before creating a pull request.'
    )
  }
  const originUrl = await getRemoteUrl(repoPath)
  const origin = toWebRepository(originUrl)
  if (origin === null) {
    throw new Error(
      'No GitHub-style origin — there is no host to open a pull request against.'
    )
  }
  const upstreamUrl = await getRemoteUrlNamed(repoPath, 'upstream')
  const upstream =
    upstreamUrl === null ? null : toWebRepository(upstreamUrl)
  const forkLayout =
    upstream !== null && !sameRepository(upstreamUrl, originUrl)

  const baseRepo = forkLayout && upstream !== null ? upstream : origin
  const baseRemote = forkLayout ? 'upstream' : 'origin'
  const baseRemoteUrl =
    forkLayout && upstreamUrl !== null ? upstreamUrl : (originUrl ?? '')
  const baseBranch = await defaultBranchOf(repoPath, baseRemote, baseRemoteUrl)

  if (!forkLayout && branch === baseBranch) {
    throw new Error(
      'The current branch is the default branch — there is nothing to merge into it. Switch to a branch, push it, then open the pull request.'
    )
  }

  if (!(await refExists(repoPath, `refs/remotes/origin/${branch}`))) {
    throw new Error(
      'Push this branch first — the pull request sends it as its head.'
    )
  }

  let head: PullRequestHead = { branch }
  if (forkLayout) {
    const segments = origin.path.split('/')
    if (segments.length >= 2) {
      head = {
        branch,
        forkOwner: segments[0],
        forkName: segments.slice(1).join('/')
      }
    }
  }
  return pullRequestUrl(baseRepo, baseBranch, head)
}
