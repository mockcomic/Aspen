/**
 * Pure helpers for the generic git-auth dialog (GD's ui/generic-git-auth):
 * detecting auth failures, finding the host of a remote, and building the
 * `git credential approve` payload.
 */

const AUTH_FAILURE_RE =
  /authentication failed|could not read Username|terminal prompts disabled|permission denied \(publickey|invalid username or password|bad credentials|403|requires? a password|fatal: authentication/i

export function isAuthFailure(message: string): boolean {
  return AUTH_FAILURE_RE.test(message)
}

const CERT_FAILURE_RE =
  /SSL certificate problem|self-signed certificate|unable to get local issuer certificate|certificate verify failed|server certificate verification failed/i

/** True when git rejected a TLS certificate (GD's untrusted-cert dialog). */
export function isCertFailure(message: string): boolean {
  return CERT_FAILURE_RE.test(message)
}

/**
 * Extracts the host from a git remote URL:
 *   git@github.com:owner/repo.git  → github.com
 *   https://github.com/owner/repo  → github.com
 *   ssh://git@ssh.example.com:2222/x/y.git → ssh.example.com
 * Returns null when no host can be parsed.
 */
export function parseGitHost(remoteUrl: string): string | null {
  const url = remoteUrl.trim()
  if (url.length === 0) return null
  const scp = url.match(/^([^@]+@)?([^:/]+):/)
  if (scp !== null && scp[2] !== undefined && !url.includes('://')) {
    return scp[2]
  }
  try {
    const parsed = new URL(url)
    return parsed.hostname.length > 0 ? parsed.hostname : null
  } catch {
    return null
  }
}

/**
 * The browsable host + "owner/repo" path of a git remote (scp or URL form),
 * for building web links (GD's viewOnGitHub / preview-pull-request URLs).
 */
export function webRepositoryUrl(
  remoteUrl: string
): { host: string; ownerRepo: string } | null {
  const url = remoteUrl.trim()
  if (url.length === 0) return null
  const scp = url.match(/^([^@]+@)?([^:/]+):(.+)$/)
  if (scp !== null && scp[2] !== undefined && scp[3] !== undefined && !url.includes('://')) {
    const ownerRepo = scp[3]
      .replace(/\/+$/, '')
      .replace(/\.git$/, '')
      .replace(/^\/+/, '')
    return ownerRepo.length > 0 ? { host: scp[2], ownerRepo } : null
  }
  try {
    const parsed = new URL(url)
    const ownerRepo = parsed.pathname
      .replace(/\/+$/, '')
      .replace(/\.git$/, '')
      .replace(/^\/+/, '')
    return parsed.hostname.length > 0 && ownerRepo.length > 0
      ? { host: parsed.hostname, ownerRepo }
      : null
  } catch {
    return null
  }
}

/**
 * GD's preview-pull-request URL: the compare page for head vs base with
 * `?expand=1` (the new-PR form pre-filled). Null when the remote has no
 * browsable form or there is no head branch.
 */
export function comparePreviewUrl(
  remoteUrl: string | null,
  head: string,
  base: string
): string | null {
  if (remoteUrl === null || head.length === 0 || head === '(detached)') {
    return null
  }
  const web = webRepositoryUrl(remoteUrl)
  if (web === null) return null
  const safeBase = base.length > 0 ? base : 'main'
  return `https://${web.host}/${web.ownerRepo}/compare/${encodeURIComponent(
    safeBase
  )}...${encodeURIComponent(head)}?expand=1`
}

/** The stdin payload for `git credential approve` (blank line terminates). */
export function credentialApproveInput(
  host: string,
  username: string,
  password: string
): string {
  return [
    `protocol=https`,
    `host=${host}`,
    `username=${username}`,
    `password=${password}`,
    ''
  ].join('\n')
}