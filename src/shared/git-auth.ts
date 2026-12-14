
const AUTH_FAILURE_RE =
  /authentication failed|could not read Username|terminal prompts disabled|permission denied \(publickey|invalid username or password|bad credentials|403|requires? a password|fatal: authentication/i

export function isAuthFailure(message: string): boolean {
  return AUTH_FAILURE_RE.test(message)
}

const CERT_FAILURE_RE =
  /SSL certificate problem|self-signed certificate|unable to get local issuer certificate|certificate verify failed|server certificate verification failed/i

export function isCertFailure(message: string): boolean {
  return CERT_FAILURE_RE.test(message)
}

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