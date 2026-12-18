import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  GITEA_COM,
  buildGiteaCreateRepoBody,
  giteaClient,
  giteaOwnerKnown,
  listGiteaPullRequests,
  mapGiteaIdentity,
  mapGiteaOwners,
  mapGiteaPullRequest,
  mapGiteaRepo,
  mapGiteaRepoPage,
  normalizeGiteaApiBase
} from '../src/main/providers/gitea'
import type { AccountInfo, CreateRepoRequest } from '../src/shared/models'
import type { RepoPageRequest } from '../src/main/providers/types'

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    headers: new Headers(),
    json: async () => body,
    text: async () => JSON.stringify(body)
  }
}

const account: Pick<AccountInfo, 'id' | 'login'> = { id: 'acct-1', login: 'octo' }

function repoRequest(overrides: Partial<RepoPageRequest> = {}): RepoPageRequest {
  return { search: '', cursor: null, perPage: 50, ...overrides }
}

describe('normalizeGiteaApiBase', () => {
  it('defaults to gitea.com and keeps an explicit instance root', () => {
    expect(normalizeGiteaApiBase(undefined)).toBe(GITEA_COM)
    expect(normalizeGiteaApiBase('   ')).toBe(GITEA_COM)
    expect(normalizeGiteaApiBase('https://codeberg.org')).toBe('https://codeberg.org')
  })

  it('adds a scheme, trims slashes, and strips a trailing /api/v1', () => {
    expect(normalizeGiteaApiBase('gitea.example.com')).toBe('https://gitea.example.com')
    expect(normalizeGiteaApiBase('https://gitea.example.com/api/v1')).toBe(
      'https://gitea.example.com'
    )
    expect(normalizeGiteaApiBase('https://gitea.example.com/')).toBe('https://gitea.example.com')
  })

  it('keeps a plain-http LAN instance with its scheme, port and subpath', () => {
    expect(normalizeGiteaApiBase('http://nas.local:3000')).toBe('http://nas.local:3000')
    expect(normalizeGiteaApiBase('http://nas.local:3000/api/v1')).toBe('http://nas.local:3000')
    expect(normalizeGiteaApiBase('http://nas.local:3000/gitea')).toBe('http://nas.local:3000/gitea')
  })
})

describe('mapGiteaIdentity', () => {
  it('reads username, full_name, avatar_url and email', () => {
    expect(
      mapGiteaIdentity({
        username: 'octo',
        full_name: 'Octo Cat',
        avatar_url: 'https://codeberg.org/avatar/1',
        email: 'octo@example.test'
      })
    ).toEqual({
      login: 'octo',
      displayName: 'Octo Cat',
      avatarUrl: 'https://codeberg.org/avatar/1',
      email: 'octo@example.test'
    })
  })

  it('falls back to the login and nulls without a username', () => {
    expect(mapGiteaIdentity({ username: 'octo' })).toEqual({
      login: 'octo',
      displayName: 'octo',
      avatarUrl: null,
      email: null
    })
    expect(mapGiteaIdentity({})).toBeNull()
  })
})

describe('mapGiteaRepo', () => {
  it('maps a repository record', () => {
    expect(
      mapGiteaRepo(
        {
          name: 'repo',
          full_name: 'octo/repo',
          clone_url: 'https://codeberg.org/octo/repo.git',
          ssh_url: 'git@codeberg.org:octo/repo.git',
          html_url: 'https://codeberg.org/octo/repo',
          private: true,
          default_branch: 'trunk',
          updated_at: '2026-01-01T00:00:00Z',
          description: 'desc',
          owner: { username: 'octo' }
        },
        'acct-1'
      )
    ).toEqual({
      accountId: 'acct-1',
      fullName: 'octo/repo',
      name: 'repo',
      isPrivate: true,
      cloneUrl: 'https://codeberg.org/octo/repo.git',
      sshUrl: 'git@codeberg.org:octo/repo.git',
      webUrl: 'https://codeberg.org/octo/repo',
      defaultBranch: 'trunk',
      pushedAt: '2026-01-01T00:00:00Z',
      description: 'desc'
    })
  })

  it('derives the full name and web URL from the owner and clone URL', () => {
    const repo = mapGiteaRepo(
      { name: 'repo', clone_url: 'https://codeberg.org/octo/repo.git', owner: 'octo' },
      'acct-1'
    )
    expect(repo?.fullName).toBe('octo/repo')
    expect(repo?.webUrl).toBe('https://codeberg.org/octo/repo')
  })

  it('nulls without a name or clone URL', () => {
    expect(mapGiteaRepo({ owner: 'octo' }, 'acct-1')).toBeNull()
    expect(mapGiteaRepo({ name: 'repo' }, 'acct-1')).toBeNull()
  })
})

describe('mapGiteaRepoPage', () => {
  const repo = {
    name: 'r',
    clone_url: 'https://codeberg.org/octo/r.git',
    owner: { username: 'octo' }
  }

  it('infers the next cursor from a full page', () => {
    const page = mapGiteaRepoPage([repo, repo], 'acct-1', 1, 2)
    expect(page.items).toHaveLength(2)
    expect(page.nextCursor).toBe('2')
  })

  it('stops paging on a partial page', () => {
    const page = mapGiteaRepoPage([repo], 'acct-1', 1, 2)
    expect(page.items).toHaveLength(1)
    expect(page.nextCursor).toBeNull()
  })

  it('tolerates a non-array body', () => {
    expect(mapGiteaRepoPage(null, 'acct-1', 1, 2)).toEqual({ items: [], nextCursor: null })
  })
})

describe('mapGiteaOwners', () => {
  it('maps organizations', () => {
    expect(
      mapGiteaOwners([
        { username: 'team', full_name: 'The Team' },
        { username: 'solo' }
      ])
    ).toEqual([
      { name: 'team', displayName: 'The Team', kind: 'organization' },
      { name: 'solo', displayName: 'solo', kind: 'organization' }
    ])
  })

  it('returns empty for a non-array body', () => {
    expect(mapGiteaOwners({})).toEqual([])
  })
})

describe('giteaOwnerKnown', () => {
  it('matches case-insensitively and treats an empty owner as known', () => {
    expect(giteaOwnerKnown([{ username: 'Team' }], 'team')).toBe(true)
    expect(giteaOwnerKnown([{ username: 'Team' }], 'other')).toBe(false)
    expect(giteaOwnerKnown([], '  ')).toBe(true)
    expect(giteaOwnerKnown(null, 'team')).toBe(false)
  })
})

describe('buildGiteaCreateRepoBody', () => {
  it('sends name, description and private', () => {
    const request: CreateRepoRequest = {
      owner: 'team',
      name: 'repo',
      description: 'desc',
      isPrivate: true
    }
    expect(buildGiteaCreateRepoBody(request)).toEqual({
      name: 'repo',
      description: 'desc',
      private: true
    })
  })
})

describe('mapGiteaPullRequest', () => {
  it('maps a Gitea pull request record', () => {
    expect(
      mapGiteaPullRequest({
        number: 15693,
        title: 'Fix avatars',
        html_url: 'https://nas.local:3000/forgejo/forgejo/pulls/15693',
        user: { login: 'n0toose' },
        head: {
          ref: 'fix/avatars',
          label: 'fix/avatars',
          repo: {
            full_name: 'n0toose/forgejo',
            clone_url: 'https://nas.local:3000/n0toose/forgejo.git'
          }
        },
        base: { ref: 'forgejo', label: 'forgejo' },
        draft: false,
        mergeable: true,
        updated_at: '2026-12-16T22:23:43+01:00'
      })
    ).toEqual({
      number: 15693,
      title: 'Fix avatars',
      author: 'n0toose',
      headRef: 'fix/avatars',
      headRepoFullName: 'n0toose/forgejo',
      headCloneUrl: 'https://nas.local:3000/n0toose/forgejo.git',
      baseRef: 'forgejo',
      htmlUrl: 'https://nas.local:3000/forgejo/forgejo/pulls/15693',
      draft: false,
      updatedAt: '2026-12-16T22:23:43+01:00',
      mergeable: true
    })
  })

  it('derives the branch from an owner:label head and nulls without essentials', () => {
    expect(
      mapGiteaPullRequest({
        number: 2,
        title: 't',
        html_url: 'https://nas.local:3000/o/r/pulls/2',
        head: { label: 'octo:feature', repo: { full_name: 'octo/r' } },
        base: { ref: 'main' }
      })?.headRef
    ).toBe('feature')
    expect(mapGiteaPullRequest({ title: 't', html_url: 'u' })).toBeNull()
    expect(mapGiteaPullRequest(null)).toBeNull()
  })
})

describe('listGiteaPullRequests', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('lists open pull requests from the instance pulls endpoint', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse([
        {
          number: 7,
          title: 'Add thing',
          html_url: 'https://nas.local:3000/octo/repo/pulls/7',
          user: { login: 'octo' },
          head: { ref: 'thing', repo: { full_name: 'octo/repo' } },
          base: { ref: 'main' }
        }
      ])
    )
    vi.stubGlobal('fetch', fetchMock)
    const prs = await listGiteaPullRequests('http://nas.local:3000', 'tok', 'octo/repo')
    expect(prs).toHaveLength(1)
    expect(prs[0]?.headRef).toBe('thing')
    expect(fetchMock).toHaveBeenCalledWith(
      'http://nas.local:3000/api/v1/repos/octo/repo/pulls?state=open&limit=50&sort=recentupdate&order=desc',
      expect.objectContaining({
        headers: { Authorization: 'token tok', Accept: 'application/json' }
      })
    )
  })

  it('surfaces a 401 as a reconnect message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ message: 'bad' }, 401)))
    await expect(
      listGiteaPullRequests('http://nas.local:3000', 'tok', 'octo/repo')
    ).rejects.toThrow(/token expired or was revoked/)
  })
})

describe('giteaClient', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('validates a token against /api/v1/user with the token header', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ username: 'octo', full_name: 'Octo Cat' })
    )
    vi.stubGlobal('fetch', fetchMock)
    const identity = await giteaClient.validate('https://codeberg.org', 'tok', 'pat')
    expect(identity.login).toBe('octo')
    expect(fetchMock).toHaveBeenCalledWith(
      'https://codeberg.org/api/v1/user',
      expect.objectContaining({ headers: { Authorization: 'token tok' } })
    )
  })

  it('surfaces a 401 as a provider error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ message: 'bad token' }, 401)))
    await expect(
      giteaClient.validate('https://codeberg.org', 'tok', 'pat')
    ).rejects.toThrow(/Gitea rejected the token \(401\)/)
  })

  it('lists repos page by page from /user/repos', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse([
        { name: 'a', clone_url: 'https://codeberg.org/octo/a.git', owner: { username: 'octo' } },
        { name: 'b', clone_url: 'https://codeberg.org/octo/b.git', owner: { username: 'octo' } }
      ])
    )
    vi.stubGlobal('fetch', fetchMock)
    const page = await giteaClient.listRepos(
      'https://codeberg.org',
      account,
      'tok',
      'pat',
      repoRequest({ cursor: '1', perPage: 2 })
    )
    expect(page.items).toHaveLength(2)
    expect(page.nextCursor).toBe('2')
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/v1/user/repos?page=1&limit=2'),
      expect.objectContaining({ headers: { Authorization: 'token tok' } })
    )
  })

  it('searches through /repos/search when a query is set', async () => {
    const fetchMock = vi.fn(async () => jsonResponse([]))
    vi.stubGlobal('fetch', fetchMock)
    await giteaClient.listRepos(
      'https://codeberg.org',
      account,
      'tok',
      'pat',
      repoRequest({ search: 'foo' })
    )
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/v1/repos/search'),
      expect.anything()
    )
  })

  it('refuses to create in an org the account does not belong to', async () => {
    const fetchMock = vi.fn(async (url: unknown) =>
      String(url).includes('/user/orgs') ? jsonResponse([{ username: 'other' }]) : jsonResponse({})
    )
    vi.stubGlobal('fetch', fetchMock)
    const request: CreateRepoRequest = {
      owner: 'team',
      name: 'repo',
      description: '',
      isPrivate: false
    }
    await expect(
      giteaClient.createRepo('https://codeberg.org', account, 'tok', 'pat', request)
    ).rejects.toThrow(/will not let octo create a repository in team/)
  })

  it('creates in the user namespace when the owner matches the login', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        name: 'repo',
        clone_url: 'https://codeberg.org/octo/repo.git',
        owner: { username: 'octo' }
      })
    )
    vi.stubGlobal('fetch', fetchMock)
    const request: CreateRepoRequest = {
      owner: 'octo',
      name: 'repo',
      description: '',
      isPrivate: false
    }
    const created = await giteaClient.createRepo(
      'https://codeberg.org',
      account,
      'tok',
      'pat',
      request
    )
    expect(created.fullName).toBe('octo/repo')
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/v1/user/repos'),
      expect.objectContaining({ method: 'POST' })
    )
  })

  it('rejects a malformed fork target before touching the network', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(
      giteaClient.forkRepo('https://codeberg.org', account, 'tok', 'pat', 'no-slash')
    ).rejects.toThrow(/expected owner\/repo/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('forks via /repos/{owner}/{repo}/forks', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        name: 'repo',
        clone_url: 'https://codeberg.org/octo/repo.git',
        owner: { username: 'octo' }
      })
    )
    vi.stubGlobal('fetch', fetchMock)
    const fork = await giteaClient.forkRepo(
      'https://codeberg.org',
      account,
      'tok',
      'pat',
      'up/repo'
    )
    expect(fork.fullName).toBe('octo/repo')
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/v1/repos/up/repo/forks'),
      expect.objectContaining({ method: 'POST' })
    )
  })
})