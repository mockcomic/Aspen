import { toWebRepository } from './github-url'

export interface GitTokenCredential {
  readonly user: string
  readonly token: string
}

const AUTH_FAILURE_PATTERNS: ReadonlyArray<RegExp> = [
  /could not read (a )?username for/i,
  /could not read password for/i,
  /terminal prompts disabled/i,
  /cannot prompt interactively/i,
  /authentication failed/i,
  /invalid username or (password|token)/i,
  /http basic: access denied/i,
  /support for password authentication was removed/i,
  /returned error: 401/i,
  /the requested url returned error: 403/i
]

export function isGitAuthFailure(gitOutput: string): boolean {
  return AUTH_FAILURE_PATTERNS.some(p => p.test(gitOutput))
}

const HIDDEN_REPOSITORY_PATTERNS: ReadonlyArray<RegExp> = [
  /returned error: 404/i,
  /repository\b.*\bnot found/i,
  /the project you were looking for could not be found/i,
  /access restricted/i
]

export function isHiddenRepositoryFailure(gitOutput: string): boolean {
  return HIDDEN_REPOSITORY_PATTERNS.some(p => p.test(gitOutput))
}

export function isTokenRejected(gitOutput: string): boolean {
  return isGitAuthFailure(gitOutput) || isHiddenRepositoryFailure(gitOutput)
}

export interface TokenCandidate {
  readonly login: string
  readonly credential: GitTokenCredential
}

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

export function httpsHostOf(remoteUrl: string): string | null {
  try {
    const url = new URL(remoteUrl)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    return url.hostname.toLowerCase()
  } catch {
    return null
  }
}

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
