
import type { AccountProvider } from '../../shared/models'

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
  let webScheme = 'https'
  let webPort = ''

  const scheme =
    /^([a-z][a-z0-9+.-]*):\/\/(?:[^@/]+@)?([^/:]+)(?::(\d+))?\/(.+)$/i.exec(
      trimmed
    )
  if (scheme !== null) {
    const proto = scheme[1].toLowerCase()
    host = scheme[2]
    path = scheme[4]
    if (proto === 'http' || proto === 'https') {
      // A plain-http LAN instance (e.g. http://nas:3000) keeps its scheme and
      // port; ssh:// and git:// remotes still browse over https.
      webScheme = proto
      const port = scheme[3]
      const defaultPort = proto === 'http' ? '80' : '443'
      if (port !== undefined && port !== defaultPort) webPort = port
    }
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

  const authority = webPort.length > 0 ? `${host}:${webPort}` : host
  return {
    webUrl: `${webScheme}://${authority}/${segments.join('/')}`,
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
  head: PullRequestHead,
  providerHint?: AccountProvider
): string {
  const host = baseRepo.host.toLowerCase()
  if (isGitLabHost(baseRepo.host)) {
    const params = new URLSearchParams()
    params.set('merge_request[source_branch]', head.branch)
    params.set('merge_request[target_branch]', baseBranch)
    return `${baseRepo.webUrl}/-/merge_requests/new?${params.toString()}`
  }
  if (host === 'bitbucket.org' || host === 'www.bitbucket.org') {
    return `${baseRepo.webUrl}/pull-requests/`
  }
  if (providerHint === 'gitea' || host === 'codeberg.org' || host === 'gitea.com') {
    const giteaHead =
      head.forkOwner !== undefined && head.forkName !== undefined
        ? `${head.forkOwner}/${head.forkName}:${head.branch}`
        : head.branch
    return `${baseRepo.webUrl}/compare/${encodeRef(baseBranch)}...${encodeRef(giteaHead).replace(/%3A/g, ':')}?expand=1`
  }
  const headRef =
    head.forkOwner !== undefined && head.forkName !== undefined
      ? `${head.forkOwner}:${head.forkName}:${head.branch}`
      : head.branch
  const encoded = encodeRef(headRef).replace(/%3A/g, ':')
  return `${baseRepo.webUrl}/compare/${encodeRef(baseBranch)}...${encoded}?expand=1`
}
