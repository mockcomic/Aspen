
export interface WebRepository {
  readonly webUrl: string
  readonly host: string
  readonly path: string
}

export function toWebRepository(remoteUrl: string | null): WebRepository | null {
  if (remoteUrl === null) return null
  const trimmed = remoteUrl.trim()
  if (trimmed.length === 0) return null

  let host = ''
  let path = ''

  const scheme = /^(?:https?|ssh|git):\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+)$/i.exec(
    trimmed
  )
  if (scheme !== null) {
    host = scheme[1]
    path = scheme[2]
  } else {
    const scp = /^(?:[^@/]+@)?([^:/\\\s]+):(.+)$/i.exec(trimmed)
    if (scp === null) return null
    host = scp[1]
    path = scp[2]
    if (host.length === 1) return null
  }

  const cleanPath = path
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+/, '')

  const segments = cleanPath.split('/').filter(s => s.length > 0)
  if (host.length === 0 || segments.length < 2) return null

  return {
    webUrl: `https://${host}/${segments.join('/')}`,
    host,
    path: segments.join('/')
  }
}

function isGitLabHost(host: string): boolean {
  const name = host.toLowerCase()
  return name === 'gitlab.com' || name.endsWith('.gitlab.com') || name.includes('gitlab')
}

function projectPath(repo: WebRepository, kind: 'commit' | 'tree' | 'compare'): string {
  return isGitLabHost(repo.host) ? `/-/${kind}/` : `/${kind}/`
}

export function newIssueUrl(repo: WebRepository): string {
  return isGitLabHost(repo.host) ? `${repo.webUrl}/-/issues/new` : `${repo.webUrl}/issues/new`
}

export function commitUrl(repo: WebRepository, sha: string): string {
  return `${repo.webUrl}${projectPath(repo, 'commit')}${encodeURIComponent(sha)}`
}

function encodeRef(ref: string): string {
  return encodeURIComponent(ref).replace(/%2F/g, '/')
}

export function branchUrl(repo: WebRepository, branch: string): string {
  return `${repo.webUrl}${projectPath(repo, 'tree')}${encodeRef(branch)}`
}

export function compareUrl(
  repo: WebRepository,
  base: string,
  head: string
): string {
  return `${repo.webUrl}${projectPath(repo, 'compare')}${encodeRef(base)}...${encodeRef(head)}`
}

export interface PullRequestHead {
  readonly branch: string
  readonly forkOwner?: string
  readonly forkName?: string
}

export function pullRequestUrl(
  baseRepo: WebRepository,
  baseBranch: string,
  head: PullRequestHead
): string {
  if (isGitLabHost(baseRepo.host)) {
    const params = new URLSearchParams()
    params.set('merge_request[source_branch]', head.branch)
    params.set('merge_request[target_branch]', baseBranch)
    return `${baseRepo.webUrl}/-/merge_requests/new?${params.toString()}`
  }
  const headRef =
    head.forkOwner !== undefined && head.forkName !== undefined
      ? `${head.forkOwner}:${head.forkName}:${head.branch}`
      : head.branch
  const encoded = encodeRef(headRef).replace(/%3A/g, ':')
  return `${baseRepo.webUrl}/compare/${encodeRef(baseBranch)}...${encoded}?expand=1`
}
