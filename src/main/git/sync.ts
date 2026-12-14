import { basename } from 'path'
import { gitTokenCredentials, githubAccountCoversHost } from '../accounts'
import { prepareRepositoryFolder } from './init'
import { buildTokenAuthEnv, isTokenRejected } from './auth'
import type { GitTokenCredential } from './auth'
import {
  execGit,
  GitExecError,
  type GitExecOptions,
  type GitExecResult
} from './exec'
import {
  NO_ORIGIN_MESSAGE,
  PUSH_NEEDS_FORK_MESSAGE,
  PUSH_NEEDS_PULL_MESSAGE,
  isPushPermissionDenied,
  isRemoteMovedAhead
} from '../../shared/push-rejection'
import { getStatus } from './status'
import { toWebRepository } from './github-url'

/**
 * Run a hosted-remote git command as the signed-in account: the account's
 * token rides on the very first request, so git authenticates without
 * consulting the system credential helper and the user is never asked to sign
 * a repository in again (see git/auth.ts).
 *
 * `pinned` is the account a caller committed to — publish and the fork flow,
 * where the user chose the destination. It goes first even when another
 * account serves the same host. After it come the remaining accounts for that
 * host, the repository's own owner before the rest. When every token is turned
 * away, or there is no token to offer (ssh remote, signed out, a self-hosted
 * host nobody signed into), the verb reruns once with nothing injected — the
 * old behaviour, where the user's own helper, netrc, or ssh key gets its turn.
 *
 * When both halves fail, the token failure is what surfaces: git's "terminal
 * prompts disabled" names nothing a user can act on, while "Permission to
 * octo/repo denied to work-bot" names the account and the refusal — and the
 * renderer's Pull & Push and Create Fork buttons key off those messages (see
 * shared/push-rejection.ts). Any other failure — a dead network, a missing
 * path, a rejected non-fast-forward — surfaces immediately, without a second
 * attempt. Exported for the fork flow (git/fork.ts), whose pinned push needs
 * the identical fallback.
 */
export async function execGitWithAccountToken(
  args: ReadonlyArray<string>,
  options: GitExecOptions,
  remoteUrl: string | null,
  pinned: GitTokenCredential | null = null
): Promise<GitExecResult> {
  const ordered: GitTokenCredential[] = pinned === null ? [] : [pinned]
  if (remoteUrl !== null) {
    for (const credential of await gitTokenCredentials(remoteUrl)) {
      if (!ordered.some(used => used.token === credential.token)) {
        ordered.push(credential)
      }
    }
  }
  let tokenError: unknown = null
  for (const credential of ordered) {
    const env =
      remoteUrl === null ? null : buildTokenAuthEnv(remoteUrl, credential)
    if (env === null) break
    try {
      return await execGit(args, {
        ...options,
        env: { ...(options.env ?? {}), ...env }
      })
    } catch (err) {
      if (
        !(err instanceof GitExecError) ||
        !isTokenRejected(`${err.result.stderr}\n${err.result.stdout}`)
      ) {
        throw err
      }
      if (tokenError === null) tokenError = err
    }
  }
  try {
    return await execGit(args, options)
  } catch (err) {
    // A credential the host refused is the more useful verdict than the
    // helper's refusal to prompt, so prefer it once the fallback also failed.
    if (tokenError !== null) throw tokenError
    throw err
  }
}

/**
 * execGitWithAccountToken with no pinned account: any signed-in account for
 * the host, the repository's owner first. The name stays for the sync verbs,
 * whose call sites read as "run this, and authenticate".
 */
export async function execGitWithTokenRetry(
  args: ReadonlyArray<string>,
  options: GitExecOptions,
  remoteUrl: string | null
): Promise<GitExecResult> {
  return execGitWithAccountToken(args, options, remoteUrl)
}

async function requireOrigin(repoPath: string): Promise<string> {
  const remoteUrl = await getRemoteUrl(repoPath)
  if (remoteUrl === null) throw new Error(NO_ORIGIN_MESSAGE)
  return remoteUrl
}

export async function fetch(repoPath: string): Promise<string> {
  const remoteUrl = await requireOrigin(repoPath)
  const r = await execGitWithTokenRetry(
    ['fetch', '--prune', 'origin'],
    { cwd: repoPath, timeoutMs: 120_000 },
    remoteUrl
  )
  return (r.stderr + r.stdout).trim()
}

export async function push(repoPath: string): Promise<string> {
  const status = await getStatus(repoPath)
  if (status.detached || status.branch.length === 0) {
    throw new Error('Cannot push while on a detached HEAD.')
  }

  const upstream = await hasUpstream(repoPath)
  const args = upstream
    ? ['push']
    : ['push', '--set-upstream', 'origin', status.branch]

  const remoteUrl = await requireOrigin(repoPath)
  let r: GitExecResult
  try {
    r = await execGitWithTokenRetry(
      args,
      { cwd: repoPath, timeoutMs: 120_000 },
      remoteUrl
    )
  } catch (err) {
    if (err instanceof GitExecError && isRemoteMovedAhead(err.result.stderr)) {
      throw new Error(PUSH_NEEDS_PULL_MESSAGE)
    }
    if (
      err instanceof GitExecError &&
      isPushPermissionDenied(`${err.result.stderr}\n${err.result.stdout}`)
    ) {
      const web = toWebRepository(remoteUrl)
      if (web !== null && (await githubAccountCoversHost(web.host))) {
        throw new Error(PUSH_NEEDS_FORK_MESSAGE)
      }
      throw new Error(
        'Push rejected — you do not have write access to this repository.'
      )
    }
    throw err
  }
  return (r.stderr + r.stdout).trim()
}

export async function pushBranch(
  repoPath: string,
  branch: string
): Promise<string> {
  const trimmed = branch.trim()
  if (trimmed.length === 0 || trimmed === '(detached)') {
    throw new Error('Pick a branch to push.')
  }
  const remoteUrl = await requireOrigin(repoPath)
  const upstream = await execGit(
    [
      'rev-parse',
      '--verify',
      '--quiet',
      '--end-of-options',
      `refs/heads/${trimmed}@{u}`
    ],
    { cwd: repoPath, successExitCodes: new Set([0, 1]), timeoutMs: 10_000 }
  )
  const args =
    upstream.exitCode === 0
      ? ['push', 'origin', trimmed]
      : ['push', '--set-upstream', 'origin', trimmed]
  try {
    const r = await execGitWithTokenRetry(
      args,
      { cwd: repoPath, timeoutMs: 120_000 },
      remoteUrl
    )
    return (r.stderr + r.stdout).trim()
  } catch (err) {
    if (err instanceof GitExecError && isRemoteMovedAhead(err.result.stderr)) {
      throw new Error(PUSH_NEEDS_PULL_MESSAGE)
    }
    if (
      err instanceof GitExecError &&
      isPushPermissionDenied(`${err.result.stderr}\n${err.result.stdout}`)
    ) {
      throw new Error(
        'Push rejected — you do not have write access to this repository.'
      )
    }
    throw err
  }
}

export async function pull(repoPath: string): Promise<string> {
  const status = await getStatus(repoPath)
  if (status.detached) {
    throw new Error('Cannot pull while on a detached HEAD — check out a branch first.')
  }
  const upstream = await hasUpstream(repoPath)
  const args =
    upstream || status.detached ? ['pull'] : ['pull', 'origin', status.branch]

  const remoteUrl = await requireOrigin(repoPath)
  const r = await execGitWithTokenRetry(
    args,
    { cwd: repoPath, timeoutMs: 300_000 },
    remoteUrl
  )
  return (r.stderr + r.stdout).trim()
}

async function hasUpstream(repoPath: string): Promise<boolean> {
  try {
    const r = await execGit(
      ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'],
      { cwd: repoPath, timeoutMs: 10_000 }
    )
    return r.stdout.trim().length > 0
  } catch (err) {
    if (err instanceof GitExecError) return false
    throw err
  }
}

export async function getRemoteUrl(
  repoPath: string
): Promise<string | null> {
  try {
    const r = await execGit(['config', '--get', 'remote.origin.url'], {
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

/** The URL registered for one named remote, or null when it does not exist. */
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

/**
 * Points `origin` at `url`, adding the remote when the repository has none.
 * Refuses to silently move an existing, different origin.
 */
export async function addRemote(
  repoPath: string,
  url: string
): Promise<void> {
  const trimmed = url.trim()
  if (trimmed.length === 0) {
    throw new Error('Enter a repository URL.')
  }
  const existing = await getRemoteUrl(repoPath)
  if (existing === null) {
    await execGit(['remote', 'add', 'origin', trimmed], {
      cwd: repoPath,
      timeoutMs: 20_000
    })
    return
  }
  if (existing === trimmed) return
  throw new Error(
    `origin already points at ${existing}\nEnter a different remote URL or update .git/config manually.`
  )
}

export async function setRemoteUrl(
  repoPath: string,
  url: string
): Promise<void> {
  const trimmed = url.trim()
  if (trimmed.length === 0) {
    throw new Error('Enter a repository URL.')
  }
  const existing = await getRemoteUrl(repoPath)
  if (existing === null) {
    await execGit(['remote', 'add', 'origin', trimmed], {
      cwd: repoPath,
      timeoutMs: 20_000
    })
    return
  }
  if (existing === trimmed) return
  await execGit(['remote', 'set-url', 'origin', trimmed], {
    cwd: repoPath,
    timeoutMs: 20_000
  })
}

export async function precheckPublish(repoPath: string): Promise<void> {
  const existing = await getRemoteUrl(repoPath)
  if (existing !== null) {
    throw new Error(
      `This repository already has an origin (${existing}) — Push publishes the current branch.`
    )
  }
  try {
    await execGit(['rev-parse', '--verify', 'HEAD'], {
      cwd: repoPath,
      timeoutMs: 15_000
    })
  } catch (err) {
    if (err instanceof GitExecError) {
      throw new Error('Make your first commit before publishing this repository.')
    }
    throw err
  }
  const status = await getStatus(repoPath)
  if (status.detached || status.branch.length === 0) {
    throw new Error(
      'Cannot publish while on a detached HEAD — check out a branch first.'
    )
  }
}

/**
 * The git half of publishing: point `origin` at the freshly created hosted
 * repository and push the current branch with upstream tracking, pinned to
 * the publishing account's own token so several accounts on one host can
 * never push as the wrong one. If that token cannot authenticate (an ssh
 * URL, a revoked PAT, …) the remaining signed-in accounts try, then the
 * system credential helper — the same order every other sync verb uses, so
 * a host that dislikes the new token does not fail the publish outright. If
 * the push itself fails the origin stays — retrying is a plain Push.
 */
export async function publishRepository(
  repoPath: string,
  cloneUrl: string,
  credential: GitTokenCredential | null
): Promise<string> {
  await precheckPublish(repoPath)
  const { branch } = await getStatus(repoPath)
  await addRemote(repoPath, cloneUrl)
  try {
    const r = await execGitWithAccountToken(
      ['push', '--set-upstream', 'origin', branch],
      { cwd: repoPath, timeoutMs: 120_000 },
      cloneUrl,
      credential
    )
    return (r.stderr + r.stdout).trim()
  } catch (err) {
    // The origin was added before the push, so say so on any git failure:
    // the fix is a Push, not a second publish that would collide.
    if (err instanceof GitExecError) {
      throw new Error(
        `${err.message}\nThe origin was kept — Push retries the publish.`
      )
    }
    throw err
  }
}

export async function getConfigInfo(
  repoPath: string
): Promise<{ name: string | null; email: string | null }> {
  const read = async (key: string): Promise<string | null> => {
    try {
      const r = await execGit(['config', '--get', key], {
        cwd: repoPath,
        timeoutMs: 10_000
      })
      return r.stdout.trim() || null
    } catch (err) {
      if (err instanceof GitExecError) return null
      throw err
    }
  }
  const [name, email] = await Promise.all([
    read('user.name'),
    read('user.email')
  ])
  return { name, email }
}

export async function setConfigInfo(
  repoPath: string,
  name: string,
  email: string
): Promise<void> {
  const trimmedName = name.trim()
  const trimmedEmail = email.trim()
  if (trimmedName.length === 0) {
    throw new Error('Author name cannot be empty.')
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(trimmedEmail)) {
    throw new Error('Enter a valid email address, e.g. you@example.com.')
  }
  await execGit(['config', '--local', 'user.name', trimmedName], {
    cwd: repoPath,
    timeoutMs: 10_000
  })
  await execGit(['config', '--local', 'user.email', trimmedEmail], {
    cwd: repoPath,
    timeoutMs: 10_000
  })
}

export function suggestedCloneDirectory(url: string): string {
  const cleaned = url.replace(/\/+$/, '').replace(/\.git$/, '')
  const last = cleaned.split(/[\/:]/).pop() ?? 'repository'
  return basename(last) || 'repository'
}

export async function cloneRepository(
  url: string,
  parentDir: string,
  folderName: string
): Promise<string> {
  if (url.trim().length === 0) {
    throw new Error('Enter a repository URL to clone.')
  }
  const { destination } = await prepareRepositoryFolder(parentDir, folderName)
  await execGitWithTokenRetry(
    ['clone', '--progress', '--end-of-options', url.trim(), destination],
    { cwd: parentDir, timeoutMs: 15 * 60_000 },
    url.trim()
  )
  return destination
}

export async function verifyRepository(path: string): Promise<void> {
  await execGit(['rev-parse', '--is-inside-work-tree'], {
    cwd: path,
    timeoutMs: 15_000
  })
}
