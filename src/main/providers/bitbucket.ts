import type {
  AccountAuthKind,
  CreateRepoRequest,
  ProviderOwner,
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

export const BITBUCKET_API_BASE = 'https://api.bitbucket.org/2.0'

// Bitbucket has no user-level repository list; repos live under workspaces.
// Each workspace is paged up to this many repositories before moving on.
const BITBUCKET_WORKSPACE_REPO_LIMIT = 500

export function normalizeBitbucketApiBase(raw: string | undefined): string {
  const value =
    raw === undefined || raw.trim().length === 0
      ? BITBUCKET_API_BASE
      : raw.trim().replace(/\/+$/, '')
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`
  const url = new URL(withScheme)
  const path = url.pathname.replace(/\/+$/, '')
  const root = path.replace(/\/2\.0$/i, '')
  return `${url.origin}${root}/2.0`
}

function authHeaders(token: string, _authKind: AccountAuthKind): Record<string, string> {
  return { Authorization: `Bearer ${token}` }
}

function fail(res: ApiResponse): never {
  throw new ProviderHttpError(res.status, providerErrorMessage('Bitbucket', res))
}

export function mapBitbucketIdentity(json: Record<string, unknown>): ProviderIdentity | null {
  const login = str(json.nickname)
  if (login === null) return null
  const links = isRecord(json.links) ? json.links : null
  const avatar = links !== null && isRecord(links.avatar) ? str(links.avatar.href) : null
  return {
    login,
    displayName: str(json.display_name) ?? login,
    avatarUrl: avatar,
    email: str(json.email)
  }
}

function bitbucketCloneUrl(value: unknown): string | null {
  if (!isRecord(value)) return null
  const links = value.links
  if (!isRecord(links)) return null
  const clones = links.clone
  if (!Array.isArray(clones)) return null
  let fallback: string | null = null
  for (const clone of clones) {
    if (!isRecord(clone)) continue
    const href = str(clone.href)
    if (href === null) continue
    if (str(clone.name) === 'https') return href
    if (fallback === null) fallback = href
  }
  return fallback
}

function bitbucketSshUrl(value: unknown): string | null {
  if (!isRecord(value)) return null
  const links = value.links
  if (!isRecord(links)) return null
  const clones = links.clone
  if (!Array.isArray(clones)) return null
  for (const clone of clones) {
    if (!isRecord(clone)) continue
    if (str(clone.name) === 'ssh') return str(clone.href)
  }
  return null
}

function bitbucketWebUrl(value: unknown): string | null {
  if (!isRecord(value)) return null
  const links = value.links
  if (!isRecord(links)) return null
  const html = links.html
  if (!isRecord(html)) return null
  return str(html.href)
}

export function mapBitbucketRepo(value: unknown, accountId: string): RemoteRepository | null {
  if (!isRecord(value)) return null
  const fullName = str(value.full_name)
  const cloneUrl = bitbucketCloneUrl(value)
  if (fullName === null || cloneUrl === null) return null
  const mainbranch = value.mainbranch
  const defaultBranch = isRecord(mainbranch) ? str(mainbranch.name) : null
  const webUrl = bitbucketWebUrl(value)
  return {
    accountId,
    fullName,
    name: str(value.slug) ?? fullName.split('/').pop() ?? fullName,
    isPrivate: bool(value.is_private),
    cloneUrl,
    sshUrl: bitbucketSshUrl(value),
    webUrl: webUrl ?? cloneUrl.replace(/\.git$/i, ''),
    defaultBranch,
    pushedAt: str(value.updated_on),
    description: str(value.description)
  }
}

export function mapBitbucketOwners(body: unknown): ProviderOwner[] {
  const owners: ProviderOwner[] = []
  if (!isRecord(body)) return owners
  const values = body.values
  if (!Array.isArray(values)) return owners
  for (const value of values) {
    if (!isRecord(value)) continue
    const slug = str(value.slug)
    if (slug === null) continue
    owners.push({ name: slug, displayName: str(value.name) ?? slug, kind: 'organization' })
  }
  return owners
}

function bitbucketSortFor(sort: RemoteRepoSort | undefined): string | null {
  switch (sort) {
    case 'pushed':
      return '-updated_on'
    case 'created':
      return '-created_on'
    case 'name':
      return 'name'
    default:
      return null
  }
}

async function fetchBitbucketWorkspaceSlugs(
  apiBase: string,
  token: string,
  authKind: AccountAuthKind
): Promise<string[]> {
  const res = await apiFetch(`${apiBase}/user/workspaces?pagelen=100`, {
    headers: authHeaders(token, authKind)
  })
  if (!res.ok) fail(res)
  const body = res.json
  const slugs: string[] = []
  if (isRecord(body) && Array.isArray(body.values)) {
    for (const value of body.values) {
      if (!isRecord(value)) continue
      const slug = str(value.slug)
      if (slug !== null) slugs.push(slug)
    }
  }
  return slugs
}

async function fetchBitbucketWorkspaceRepos(
  apiBase: string,
  accountId: string,
  workspace: string,
  token: string,
  authKind: AccountAuthKind,
  search: string,
  sort: RemoteRepoSort | undefined
): Promise<RemoteRepository[]> {
  const repos: RemoteRepository[] = []
  const sortParam = bitbucketSortFor(sort)
  let page = 1
  while (repos.length < BITBUCKET_WORKSPACE_REPO_LIMIT) {
    const params = new URLSearchParams({ pagelen: '100', page: String(page) })
    if (search.length > 0) params.set('q', search)
    if (sortParam !== null) params.set('sort', sortParam)
    const res = await apiFetch(
      `${apiBase}/repositories/${encodeURIComponent(workspace)}?${params.toString()}`,
      { headers: authHeaders(token, authKind) }
    )
    if (!res.ok) fail(res)
    const body = res.json
    const values = isRecord(body) && Array.isArray(body.values) ? body.values : []
    if (values.length === 0) break
    for (const value of values) {
      const mapped = mapBitbucketRepo(value, accountId)
      if (mapped !== null) repos.push(mapped)
      if (repos.length >= BITBUCKET_WORKSPACE_REPO_LIMIT) break
    }
    const next = isRecord(body) ? str(body.next) : null
    if (next === null) break
    page += 1
  }
  return repos
}

export function buildBitbucketCreateRepoBody(request: CreateRepoRequest): Record<string, unknown> {
  return {
    scm: 'git',
    is_private: request.isPrivate,
    description: request.description
  }
}

export const bitbucketClient: ProviderClient = {
  async validate(apiBase, token, authKind) {
    const res = await apiFetch(`${apiBase}/user`, {
      headers: authHeaders(token, authKind)
    })
    if (!res.ok) fail(res)
    const identity = mapBitbucketIdentity(res.json)
    if (identity === null) {
      throw new Error('Bitbucket returned an unreadable user record for this token.')
    }
    return identity
  },

  async listRepos(apiBase, account, token, authKind, request: RepoPageRequest) {
    const perPage = Math.min(100, Math.max(1, request.perPage))
    const offset = Math.max(0, Number.parseInt(request.cursor ?? '0', 10) || 0)
    const search = request.search.trim()
    const workspaces = await fetchBitbucketWorkspaceSlugs(apiBase, token, authKind)
    const all: RemoteRepository[] = []
    for (const workspace of workspaces) {
      const repos = await fetchBitbucketWorkspaceRepos(
        apiBase,
        account.id,
        workspace,
        token,
        authKind,
        search,
        request.sort
      )
      all.push(...repos)
    }
    const items = all.slice(offset, offset + perPage)
    const nextCursor = offset + perPage < all.length ? String(offset + perPage) : null
    return { items, nextCursor }
  },

  async listOwners(apiBase, account, token, authKind) {
    const res = await apiFetch(`${apiBase}/user/workspaces?pagelen=100`, {
      headers: authHeaders(token, authKind)
    })
    if (!res.ok) fail(res)
    return mapBitbucketOwners(res.json)
  },

  async createRepo(apiBase, account, token, authKind, request) {
    let owner = request.owner.trim()
    if (owner.length === 0) {
      const workspaces = await fetchBitbucketWorkspaceSlugs(apiBase, token, authKind)
      owner = workspaces[0] ?? ''
    }
    if (owner.length === 0) {
      throw new Error(
        'Bitbucket needs a workspace to create a repository in — create a workspace, or pick one as the owner.'
      )
    }
    const res = await apiFetch(
      `${apiBase}/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(request.name)}`,
      {
        method: 'POST',
        headers: {
          ...authHeaders(token, authKind),
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(buildBitbucketCreateRepoBody(request))
      }
    )
    if (!res.ok) fail(res)
    const created = mapBitbucketRepo(res.json, account.id)
    if (created === null) {
      throw new Error('Bitbucket created the repository but returned an unreadable record.')
    }
    return created
  },

  async forkRepo(apiBase, account, token, authKind, parentFullName) {
    const slash = parentFullName.indexOf('/')
    if (slash <= 0 || slash === parentFullName.length - 1) {
      throw new Error(
        `Bitbucket could not parse the parent repository “${parentFullName}” — expected workspace/repo.`
      )
    }
    const owner = parentFullName.slice(0, slash)
    const name = parentFullName.slice(slash + 1)
    const workspaces = await fetchBitbucketWorkspaceSlugs(apiBase, token, authKind)
    const target = workspaces[0] ?? ''
    if (target.length === 0) {
      throw new Error('Bitbucket needs at least one workspace to fork into — create a workspace first.')
    }
    const res = await apiFetch(
      `${apiBase}/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/forks`,
      {
        method: 'POST',
        headers: {
          ...authHeaders(token, authKind),
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ workspace: { slug: target } })
      }
    )
    if (!res.ok) fail(res)
    const fork = mapBitbucketRepo(res.json, account.id)
    if (fork === null) {
      throw new Error(`Bitbucket forked ${parentFullName} but returned an unreadable record.`)
    }
    return fork
  }
}