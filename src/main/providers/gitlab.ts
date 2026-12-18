import type {
  AccountAuthKind,
  CreateRepoRequest,
  ProviderOwner,
  RemoteRepoPage,
  RemoteRepository
} from '../../shared/models'
import {
  apiFetch,
  providerErrorMessage,
  ProviderHttpError,
  str,
  type ApiResponse
} from './http'
import type { ProviderClient, ProviderIdentity, RepoPageRequest } from './types'

export const GITLAB_COM = 'https://gitlab.com'

export function normalizeGitLabApiBase(raw: string | undefined): string {
  const value =
    raw === undefined || raw.trim().length === 0
      ? GITLAB_COM
      : raw.trim().replace(/\/+$/, '')
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`
  const url = new URL(withScheme)
  const path = url.pathname.replace(/\/+$/, '')
  const root = path.replace(/\/api\/v4$/i, '')
  return `${url.origin}${root}`
}

function authHeaders(token: string, authKind: AccountAuthKind): Record<string, string> {
  return authKind === 'pat'
    ? { 'PRIVATE-TOKEN': token }
    : { Authorization: `Bearer ${token}` }
}

export function mapGitLabIdentity(
  json: Record<string, unknown>
): ProviderIdentity | null {
  const login = str(json.username)
  if (login === null) return null
  return {
    login,
    displayName: str(json.name) ?? login,
    avatarUrl: str(json.avatar_url),
    email: str(json.email)
  }
}

export function mapGitLabProject(
  value: unknown,
  accountId: string
): RemoteRepository | null {
  if (value === null || typeof value !== 'object') return null
  const json = value as Record<string, unknown>
  const fullName = str(json.path_with_namespace)
  const cloneUrl = str(json.http_url_to_repo)
  if (fullName === null || cloneUrl === null) return null
  const isPrivate = str(json.visibility) !== 'public'
  return {
    accountId,
    fullName,
    name: str(json.path) ?? fullName.split('/').pop() ?? fullName,
    isPrivate,
    cloneUrl,
    sshUrl: str(json.ssh_url_to_repo),
    webUrl: str(json.web_url) ?? cloneUrl.replace(/\.git$/i, ''),
    defaultBranch: str(json.default_branch),
    pushedAt: str(json.last_activity_at),
    description: str(json.description)
  }
}

export function mapGitLabRepoPage(
  body: unknown,
  accountId: string,
  headers: Headers
): RemoteRepoPage {
  const items: RemoteRepository[] = []
  if (Array.isArray(body)) {
    for (const value of body) {
      const mapped = mapGitLabProject(value, accountId)
      if (mapped !== null) items.push(mapped)
    }
  }
  const next = str(headers.get('x-next-page'))
  return { items, nextCursor: next }
}

function fail(res: ApiResponse): never {
  throw new ProviderHttpError(res.status, providerErrorMessage('GitLab', res))
}

export function mapGitLabOwners(body: unknown): ProviderOwner[] {
  const owners: ProviderOwner[] = []
  if (!Array.isArray(body)) return owners
  for (const value of body) {
    if (value === null || typeof value !== 'object') continue
    const json = value as Record<string, unknown>
    const path = str(json.full_path) ?? str(json.path)
    if (path === null) continue
    const kind = json.kind === 'group' ? 'group' : 'user'
    owners.push({ name: path, displayName: str(json.name) ?? path, kind })
  }
  return owners
}

export async function fetchGitLabNamespaces(
  apiBase: string,
  token: string,
  authKind: AccountAuthKind
): Promise<unknown[]> {
  const all: unknown[] = []
  for (let page = 1; page <= 10; page += 1) {
    const res = await apiFetch(
      `${apiBase}/api/v4/namespaces?per_page=100&page=${page}`,
      { headers: authHeaders(token, authKind) }
    )
    if (!res.ok) fail(res)
    if (!Array.isArray(res.json) || res.json.length === 0) break
    all.push(...res.json)
    if (res.json.length < 100) break
  }
  return all
}

export function gitLabNamespaceIdFor(
  login: string,
  body: unknown,
  owner: string
): number | null {
  const wanted = owner.trim().toLowerCase()
  if (wanted.length === 0 || wanted === login.toLowerCase()) return null
  if (!Array.isArray(body)) return null
  for (const value of body) {
    if (value === null || typeof value !== 'object') continue
    const json = value as Record<string, unknown>
    const path = str(json.full_path) ?? str(json.path)
    if (path === null || path.toLowerCase() !== wanted) continue
    return typeof json.id === 'number' ? json.id : null
  }
  return null
}

export function buildGitLabCreateRepoBody(
  request: CreateRepoRequest,
  namespaceId: number | null
): Record<string, unknown> {
  return {
    name: request.name,
    description: request.description,
    visibility: request.isPrivate ? 'private' : 'public',
    ...(namespaceId !== null ? { namespace_id: namespaceId } : {})
  }
}

export const gitlabClient: ProviderClient = {
  async validate(apiBase, token, authKind) {
    const res = await apiFetch(`${apiBase}/api/v4/user`, {
      headers: authHeaders(token, authKind)
    })
    if (!res.ok) fail(res)
    const identity = mapGitLabIdentity(res.json)
    if (identity === null) {
      throw new Error('GitLab returned an unreadable user record for this token.')
    }
    return identity
  },

  async listRepos(apiBase, account, token, authKind, request: RepoPageRequest) {
    const page = Math.max(1, Number.parseInt(request.cursor ?? '1', 10) || 1)
    const perPage = Math.min(100, Math.max(1, request.perPage))
    const params = new URLSearchParams({
      membership: 'true',
      order_by: 'last_activity_at',
      sort: 'desc',
      per_page: String(perPage),
      page: String(page)
    })
    if (request.search.length > 0) params.set('search', request.search)
    const res = await apiFetch(
      `${apiBase}/api/v4/projects?${params.toString()}`,
      { headers: authHeaders(token, authKind) }
    )
    if (!res.ok) fail(res)
    return mapGitLabRepoPage(res.json, account.id, res.headers)
  },

  async listOwners(apiBase, _account, token, authKind) {
    const namespaces = await fetchGitLabNamespaces(apiBase, token, authKind)
    return mapGitLabOwners(namespaces)
  },

  async createRepo(apiBase, account, token, authKind, request) {
    let namespaceId: number | null = null
    const owner = request.owner.trim()
    if (owner.length > 0 && owner.toLowerCase() !== account.login.toLowerCase()) {
      const namespaces = await fetchGitLabNamespaces(apiBase, token, authKind)
      namespaceId = gitLabNamespaceIdFor(account.login, namespaces, owner)
      if (namespaceId === null) {
        throw new Error(
          `GitLab will not let ${account.login} create a repository in ${owner} — pick another owner, or an account that is a member of that group.`
        )
      }
    }
    const res = await apiFetch(`${apiBase}/api/v4/projects`, {
      method: 'POST',
      headers: {
        ...authHeaders(token, authKind),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(buildGitLabCreateRepoBody(request, namespaceId))
    })
    if (!res.ok) fail(res)
    const created = mapGitLabProject(res.json, account.id)
    if (created === null) {
      throw new Error('GitLab created the project but returned an unreadable record.')
    }
    return created
  },

  async forkRepo(_apiBase, _account, _token, _authKind, parentFullName) {
    throw new Error(
      `Forking from the app is only supported for GitHub repositories. ` +
        `Fork ${parentFullName} on GitLab, then point this repository's origin at your fork.`
    )
  }
}
