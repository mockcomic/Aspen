import type {
  AccountAuthKind,
  CreateRepoRequest,
  ProviderOwner,
  PullRequestInfo,
  RemoteRepoPage,
  RemoteRepository,
  RemoteRepoSort
} from '../../shared/models'
import {
  apiFetch,
  bool,
  isRecord,
  providerErrorMessage,
  ProviderHttpError,
  str,
  type ApiResponse
} from './http'
import type { ProviderClient, ProviderIdentity, RepoPageRequest } from './types'

export const GITEA_COM = 'https://gitea.com'

export function normalizeGiteaApiBase(raw: string | undefined): string {
  const value =
    raw === undefined || raw.trim().length === 0
      ? GITEA_COM
      : raw.trim().replace(/\/+$/, '')
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`
  const url = new URL(withScheme)
  const path = url.pathname.replace(/\/+$/, '')
  const root = path.replace(/\/api\/v1$/i, '')
  return `${url.origin}${root}`
}

// Gitea (and its Forgejo/Codeberg forks) accept the same `token` scheme for
// personal access tokens and OAuth2 access tokens.
function authHeaders(token: string, _authKind: AccountAuthKind): Record<string, string> {
  return { Authorization: `token ${token}` }
}

function fail(res: ApiResponse): never {
  throw new ProviderHttpError(res.status, providerErrorMessage('Gitea', res))
}

export function mapGiteaIdentity(json: Record<string, unknown>): ProviderIdentity | null {
  const login = str(json.username)
  if (login === null) return null
  return {
    login,
    displayName: str(json.full_name) ?? login,
    avatarUrl: str(json.avatar_url),
    email: str(json.email)
  }
}

export function mapGiteaRepo(value: unknown, accountId: string): RemoteRepository | null {
  if (!isRecord(value)) return null
  const name = str(value.name)
  const cloneUrl = str(value.clone_url)
  if (name === null || cloneUrl === null) return null
  const ownerValue = value.owner
  const ownerLogin = isRecord(ownerValue) ? str(ownerValue.username) : str(ownerValue)
  const fullName = str(value.full_name) ?? (ownerLogin !== null ? `${ownerLogin}/${name}` : name)
  const webUrl = str(value.html_url) ?? cloneUrl.replace(/\.git$/i, '')
  return {
    accountId,
    fullName,
    name,
    isPrivate: bool(value.private),
    cloneUrl,
    sshUrl: str(value.ssh_url),
    webUrl,
    defaultBranch: str(value.default_branch),
    pushedAt: str(value.updated_at) ?? str(value.updated),
    description: str(value.description)
  }
}

// Gitea's list endpoints return a bare array with no pagination headers, so the
// next cursor is inferred: a full page means there is probably more.
export function mapGiteaRepoPage(
  body: unknown,
  accountId: string,
  page: number,
  perPage: number
): RemoteRepoPage {
  const items: RemoteRepository[] = []
  const rawCount = Array.isArray(body) ? body.length : 0
  if (Array.isArray(body)) {
    for (const value of body) {
      const mapped = mapGiteaRepo(value, accountId)
      if (mapped !== null) items.push(mapped)
    }
  }
  const nextCursor = rawCount >= perPage && rawCount > 0 ? String(page + 1) : null
  return { items, nextCursor }
}

export function mapGiteaOwners(body: unknown): ProviderOwner[] {
  const owners: ProviderOwner[] = []
  if (!Array.isArray(body)) return owners
  for (const value of body) {
    if (!isRecord(value)) continue
    const name = str(value.username)
    if (name === null) continue
    owners.push({ name, displayName: str(value.full_name) ?? name, kind: 'organization' })
  }
  return owners
}

// Gitea and Forgejo serve the same pull refs GitHub does, so the pull-request
// desk can list and check out PRs from a self-hosted instance. The list shape
// differs from GitHub's, so it gets its own defensive mapper.
function giteaHeadBranch(head: Record<string, unknown> | null): string | null {
  if (head === null) return null
  const ref = str(head.ref)
  if (ref !== null) return ref
  const label = str(head.label)
  if (label === null) return null
  const colon = label.indexOf(':')
  return colon >= 0 ? label.slice(colon + 1) : label
}

export function mapGiteaPullRequest(value: unknown): PullRequestInfo | null {
  if (!isRecord(value)) return null
  const number =
    typeof value.number === 'number'
      ? value.number
      : typeof value.index === 'number'
        ? value.index
        : null
  const title = str(value.title)
  const htmlUrl = str(value.html_url)
  const head = isRecord(value.head) ? value.head : null
  const headRef = giteaHeadBranch(head)
  const headRepo = head !== null && isRecord(head.repo) ? head.repo : null
  let headRepoFullName: string | null = null
  if (headRepo !== null) {
    headRepoFullName = str(headRepo.full_name)
    if (headRepoFullName === null) {
      const ownerName = isRecord(headRepo.owner)
        ? str(headRepo.owner.username)
        : null
      const repoName = str(headRepo.name)
      if (ownerName !== null && repoName !== null) {
        headRepoFullName = `${ownerName}/${repoName}`
      }
    }
  }
  if (
    number === null ||
    title === null ||
    htmlUrl === null ||
    headRef === null ||
    headRepoFullName === null
  ) {
    return null
  }
  const base = isRecord(value.base) ? value.base : null
  return {
    number,
    title,
    author: isRecord(value.user) ? str(value.user.login) ?? 'unknown' : 'unknown',
    headRef,
    headRepoFullName,
    headCloneUrl: headRepo !== null ? str(headRepo.clone_url) : null,
    baseRef: base !== null ? str(base.ref) ?? str(base.label) ?? '' : '',
    htmlUrl,
    draft: value.draft === true,
    updatedAt: str(value.updated_at) ?? '',
    mergeable:
      value.mergeable === true ? true : value.mergeable === false ? false : null
  }
}

export async function listGiteaPullRequests(
  apiBase: string,
  token: string,
  ownerRepo: string
): Promise<PullRequestInfo[]> {
  const res = await apiFetch(
    `${apiBase}/api/v1/repos/${ownerRepo}/pulls?state=open&limit=50&sort=recentupdate&order=desc`,
    {
      headers: { Authorization: `token ${token}`, Accept: 'application/json' }
    }
  )
  if (!res.ok) {
    if (res.status === 401) {
      throw new Error(
        'The Gitea token expired or was revoked — reconnect the account in Settings ▸ Accounts.'
      )
    }
    if (res.status === 404) {
      throw new Error(
        'Gitea returned 404 for the pull-request list — the repository may be private to an account Aspen is not signed in with.'
      )
    }
    throw new Error(providerErrorMessage('Gitea', res))
  }
  const body = res.json
  return Array.isArray(body)
    ? body
        .map(mapGiteaPullRequest)
        .filter((pr): pr is PullRequestInfo => pr !== null)
    : []
}

export function giteaOwnerKnown(orgsBody: unknown, owner: string): boolean {
  const wanted = owner.trim().toLowerCase()
  if (wanted.length === 0) return true
  if (!Array.isArray(orgsBody)) return false
  for (const value of orgsBody) {
    if (!isRecord(value)) continue
    const name = str(value.username)
    if (name !== null && name.toLowerCase() === wanted) return true
  }
  return false
}

export function buildGiteaCreateRepoBody(request: CreateRepoRequest): Record<string, unknown> {
  return {
    name: request.name,
    description: request.description,
    private: request.isPrivate
  }
}

function giteaSortFor(sort: RemoteRepoSort | undefined): string | null {
  switch (sort) {
    case 'pushed':
      return 'recentupdate'
    case 'name':
      return 'alphabetical'
    default:
      return null
  }
}

export const giteaClient: ProviderClient = {
  async validate(apiBase, token, authKind) {
    const res = await apiFetch(`${apiBase}/api/v1/user`, {
      headers: authHeaders(token, authKind)
    })
    if (!res.ok) fail(res)
    const identity = mapGiteaIdentity(res.json)
    if (identity === null) {
      throw new Error('Gitea returned an unreadable user record for this token.')
    }
    return identity
  },

  async listRepos(apiBase, account, token, authKind, request: RepoPageRequest) {
    const page = Math.max(1, Number.parseInt(request.cursor ?? '1', 10) || 1)
    const perPage = Math.min(50, Math.max(1, request.perPage))
    const search = request.search.trim()
    const params = new URLSearchParams({
      page: String(page),
      limit: String(perPage)
    })
    const sort = giteaSortFor(request.sort)
    if (sort !== null) params.set('sort', sort)
    let url: string
    if (search.length > 0) {
      params.set('q', search)
      url = `${apiBase}/api/v1/repos/search?${params.toString()}`
    } else {
      url = `${apiBase}/api/v1/user/repos?${params.toString()}`
    }
    const res = await apiFetch(url, { headers: authHeaders(token, authKind) })
    if (!res.ok) fail(res)
    return mapGiteaRepoPage(res.json, account.id, page, perPage)
  },

  async listOwners(apiBase, account, token, authKind) {
    const res = await apiFetch(`${apiBase}/api/v1/user/orgs`, {
      headers: authHeaders(token, authKind)
    })
    if (!res.ok) fail(res)
    return mapGiteaOwners(res.json)
  },

  async createRepo(apiBase, account, token, authKind, request) {
    const owner = request.owner.trim()
    let url = `${apiBase}/api/v1/user/repos`
    if (owner.length > 0 && owner.toLowerCase() !== account.login.toLowerCase()) {
      const orgsRes = await apiFetch(`${apiBase}/api/v1/user/orgs`, {
        headers: authHeaders(token, authKind)
      })
      if (!orgsRes.ok) fail(orgsRes)
      if (!giteaOwnerKnown(orgsRes.json, owner)) {
        throw new Error(
          `Gitea will not let ${account.login} create a repository in ${owner} — pick another owner, or an account that is a member of that organization.`
        )
      }
      url = `${apiBase}/api/v1/orgs/${encodeURIComponent(owner)}/repos`
    }
    const res = await apiFetch(url, {
      method: 'POST',
      headers: {
        ...authHeaders(token, authKind),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(buildGiteaCreateRepoBody(request))
    })
    if (!res.ok) fail(res)
    const created = mapGiteaRepo(res.json, account.id)
    if (created === null) {
      throw new Error('Gitea created the repository but returned an unreadable record.')
    }
    return created
  },

  async forkRepo(apiBase, account, token, authKind, parentFullName) {
    const slash = parentFullName.indexOf('/')
    if (slash <= 0 || slash === parentFullName.length - 1) {
      throw new Error(
        `Gitea could not parse the parent repository “${parentFullName}” — expected owner/repo.`
      )
    }
    const owner = parentFullName.slice(0, slash)
    const name = parentFullName.slice(slash + 1)
    const res = await apiFetch(
      `${apiBase}/api/v1/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/forks`,
      {
        method: 'POST',
        headers: {
          ...authHeaders(token, authKind),
          'Content-Type': 'application/json'
        },
        body: '{}'
      }
    )
    if (!res.ok) fail(res)
    const fork = mapGiteaRepo(res.json, account.id)
    if (fork === null) {
      throw new Error(`Gitea forked ${parentFullName} but returned an unreadable record.`)
    }
    return fork
  }
}