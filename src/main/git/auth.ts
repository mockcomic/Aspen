/**
 * Credentials for hosted remotes — the signed-in account answers first.
 *
 * Aspen already holds the user's GitHub/GitLab token, so every git verb that
 * touches an https remote runs with that token attached as a host-scoped
 * `http.<url>.extraHeader` through the GIT_CONFIG_* environment (git 2.31+).
 * git then authenticates on its very first request and never consults the
 * system credential helper — which is the difference between a silent fetch
 * and a Git Credential Manager sign-in window in front of every repository.
 *
 * The helper stays the fallback, so nothing that worked before stops working.
 * With no signed-in account for the host, with an ssh remote, or when a
 * stored token is refused or cannot see the repository, the verb reruns once
 * with no injected header and whatever the user set up themselves — helper,
 * netrc, ssh key — gets its turn (see `execGitWithTokenRetry` in git/sync.ts).
 *
 * The token never appears in the command line, never lands in `.git/config`,
 * and is never sent to another host on a redirect (the config key is the URL
 * prefix, which git longest-prefix matches).
 */

import { toWebRepository } from './github-url'

export interface GitTokenCredential {
  /** Basic-auth username: the account login (GitHub) or `oauth2` (GitLab). */
  readonly user: string
  readonly token: string
}

const AUTH_FAILURE_PATTERNS: ReadonlyArray<RegExp> = [
  // git's own prompts, refused under GIT_TERMINAL_PROMPT=0.
  /could not read (a )?username for/i,
  /could not read password for/i,
  /terminal prompts disabled/i,
  /cannot prompt interactively/i,
  // Server-side rejections surfaced through the helper.
  /authentication failed/i,
  /invalid username or (password|token)/i,
  /http basic: access denied/i, // GitLab
  /support for password authentication was removed/i, // GitHub, password gone
  /returned error: 401/i,
  /the requested url returned error: 403/i
]

/** True when git failed for auth reasons a stored token could answer. */
export function isGitAuthFailure(gitOutput: string): boolean {
  return AUTH_FAILURE_PATTERNS.some(p => p.test(gitOutput))
}

/**
 * A host that hides a repository answers 404 rather than 401 — GitHub and
 * GitLab both do it for a private repository the credential cannot see, and
 * GitHub says "access restricted" for a token missing the scope. None of that
 * reads as an auth failure to the patterns above, so it gets its own
 * predicate, consulted only for an attempt that already carried a stored
 * account token: without it, a signed-in account that cannot see the
 * repository would fail the verb instead of letting the user's own credential
 * answer.
 */
const HIDDEN_REPOSITORY_PATTERNS: ReadonlyArray<RegExp> = [
  /returned error: 404/i,
  /repository\b.*\bnot found/i,
  /the project you were looking for could not be found/i,
  /access restricted/i
]

/** True when the host declined to show the repository to this credential. */
export function isHiddenRepositoryFailure(gitOutput: string): boolean {
  return HIDDEN_REPOSITORY_PATTERNS.some(p => p.test(gitOutput))
}

/**
 * True when an attempt that carried a stored account token was turned away by
 * the host — reason enough to try the next credential, and finally the
 * credential helper, instead of reporting the failure.
 */
export function isTokenRejected(gitOutput: string): boolean {
  return isGitAuthFailure(gitOutput) || isHiddenRepositoryFailure(gitOutput)
}

/** One signed-in account's credential, offered for an https remote. */
export interface TokenCandidate {
  /** The account login, matched against the remote's owner segment. */
  readonly login: string
  readonly credential: GitTokenCredential
}

/**
 * Owner-first ordering for the accounts that serve a remote's host: pushing
 * `octo/repo` goes as `octo`, not as whichever account happened to sign in
 * first. The remaining accounts keep the caller's order (sign-in order —
 * Array#sort is stable), and a URL with no owner segment to match leaves the
 * order exactly as given.
 */
export function orderTokenCandidates(
  remoteUrl: string,
  candidates: ReadonlyArray<TokenCandidate>
): GitTokenCredential[] {
  const web = toWebRepository(remoteUrl)
  const owner =
    web === null ? null : web.path.split('/')[0].toLowerCase()
  const ranked = [...candidates]
  if (owner !== null) {
    ranked.sort(
      (a, b) =>
        Number(b.login.toLowerCase() === owner) -
        Number(a.login.toLowerCase() === owner)
    )
  }
  return ranked.map(c => c.credential)
}
/** Https host of a remote URL, or null for ssh/scp-style and local paths. */
export function httpsHostOf(remoteUrl: string): string | null {
  try {
    const url = new URL(remoteUrl)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    return url.hostname.toLowerCase()
  } catch {
    return null
  }
}

/**
 * GIT_CONFIG_* environment entries that attach `Authorization: Basic …` to
 * requests for exactly the URL's origin. Returns null for non-http(s)
 * URLs (ssh remotes authenticate via keys, not tokens).
 */
export function buildTokenAuthEnv(
  remoteUrl: string,
  credential: GitTokenCredential
): Record<string, string> | null {
  let url: URL
  try {
    url = new URL(remoteUrl)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const origin = url.origin.toLowerCase()
  const basic = Buffer.from(`${credential.user}:${credential.token}`, 'utf8').toString(
    'base64'
  )
  return {
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: `http.${origin}.extraHeader`,
    GIT_CONFIG_VALUE_0: `Authorization: Basic ${basic}`
  }
}
