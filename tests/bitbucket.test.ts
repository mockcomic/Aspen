import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  BITBUCKET_API_BASE,
  bitbucketClient,
  buildBitbucketCreateRepoBody,
  mapBitbucketIdentity,
  mapBitbucketOwners,
  mapBitbucketRepo,
  normalizeBitbucketApiBase
} from '../src/main/providers/bitbucket'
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

function bbRepo(name: string, workspace = 'octo') {
  return {
    full_name: `${workspace}/${name}`,
    slug: name,
    is_private: false,
    updated_on: '2026-01-01T00:00:00Z',
    description: 'desc',
    mainbranch: { name: 'main' },
    links: {
      clone: [
        { name: 'https', href: `https://octo@bitbucket.org/${workspace}/${name}.git` },
        { name: 'ssh', href: `git@bitbucket.org:${workspace}/${name}.git` }
      ],
      html: { href: `https://bitbucket.org/${workspace}/${name}` }
    }
  }
}

describe('normalizeBitbucketApiBase', () => {
  it('defaults to the cloud API and keeps a custom root', () => {
    expect(normalizeBitbucketApiBase(undefined)).toBe(BITBUCKET_API_BASE)
    expect(normalizeBitbucketApiBase('   ')).toBe(BITBUCKET_API_BASE)
    expect(normalizeBitbucketApiBase('https://bitbucket.example.test/api')).toBe(
      'https://bitbucket.example.test/api/2.0'
    )
  })

  it('re-appends /2.0 and trims slashes', () => {
    expect(normalizeBitbucketApiBase('https://api.bitbucket.org/2.0')).toBe(BITBUCKET_API_BASE)
    expect(normalizeBitbucketApiBase('api.bitbucket.org/2.0/')).toBe(BITBUCKET_API_BASE)
  })
})

describe('mapBitbucketIdentity', () => {
  it('reads nickname, display_name, avatar link and email', () => {
    expect(
      mapBitbucketIdentity({
        nickname: 'octo',
        display_name: 'Octo Cat',
        email: 'octo@example.test',
        links: { avatar: { href: 'https://bitbucket.org/avatar/octo' } }
      })
    ).toEqual({
      login: 'octo',
      displayName: 'Octo Cat',
      avatarUrl: 'https://bitbucket.org/avatar/octo',
      email: 'octo@example.test'
    })
  })

  it('falls back to the nickname and nulls without one', () => {
    expect(mapBitbucketIdentity({ nickname: 'octo' })).toEqual({
      login: 'octo',
      displayName: 'octo',
      avatarUrl: null,
      email: null
    })
    expect(mapBitbucketIdentity({})).toBeNull()
  })
})

describe('mapBitbucketRepo', () => {
  it('maps a repository with workspace clone links', () => {
    expect(mapBitbucketRepo(bbRepo('repo'), 'acct-1')).toEqual({
      accountId: 'acct-1',
      fullName: 'octo/repo',
      name: 'repo',
      isPrivate: false,
      cloneUrl: 'https://octo@bitbucket.org/octo/repo.git',
      sshUrl: 'git@bitbucket.org:octo/repo.git',
      webUrl: 'https://bitbucket.org/octo/repo',
      defaultBranch: 'main',
      pushedAt: '2026-01-01T00:00:00Z',
      description: 'desc'
    })
  })

  it('prefers the https clone link', () => {
    const repo = mapBitbucketRepo(
      {
        full_name: 'octo/repo',
        links: {
          clone: [
            { name: 'ssh', href: 'git@bitbucket.org:octo/repo.git' },
            { name: 'https', href: 'https://bitbucket.org/octo/repo.git' }
          ]
        }
      },
      'acct-1'
    )
    expect(repo?.cloneUrl).toBe('https://bitbucket.org/octo/repo.git')
  })

  it('nulls without a full name or clone link', () => {
    expect(mapBitbucketRepo({ slug: 'repo' }, 'acct-1')).toBeNull()
    expect(mapBitbucketRepo({ full_name: 'octo/repo' }, 'acct-1')).toBeNull()
  })
})

describe('mapBitbucketOwners', () => {
  it('maps workspace values', () => {
    expect(
      mapBitbucketOwners({
        values: [
          { slug: 'team', name: 'The Team' },
          { slug: 'solo' }
        ]
      })
    ).toEqual([
      { name: 'team', displayName: 'The Team', kind: 'organization' },
      { name: 'solo', displayName: 'solo', kind: 'organization' }
    ])
  })

  it('returns empty for a body without values', () => {
    expect(mapBitbucketOwners({})).toEqual([])
    expect(mapBitbucketOwners([])).toEqual([])
  })
})

describe('buildBitbucketCreateRepoBody', () => {
  it('sends scm, is_private and description', () => {
    const request: CreateRepoRequest = {
      owner: 'team',
      name: 'repo',
      description: 'desc',
      isPrivate: true
    }
    expect(buildBitbucketCreateRepoBody(request)).toEqual({
      scm: 'git',
      is_private: true,
      description: 'desc'
    })
  })
})

describe('bitbucketClient', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('validates a token against /user with the bearer header', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ nickname: 'octo', display_name: 'Octo Cat' })
    )
    vi.stubGlobal('fetch', fetchMock)
    const identity = await bitbucketClient.validate(BITBUCKET_API_BASE, 'tok', 'pat')
    expect(identity.login).toBe('octo')
    expect(fetchMock).toHaveBeenCalledWith(
      `${BITBUCKET_API_BASE}/user`,
      expect.objectContaining({ headers: { Authorization: 'Bearer tok' } })
    )
  })

  it('surfaces a 401 as a provider error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({}, 401)))
    await expect(
      bitbucketClient.validate(BITBUCKET_API_BASE, 'tok', 'pat')
    ).rejects.toThrow(/Bitbucket rejected the token \(401\)/)
  })

  it('lists repos across workspaces with an offset cursor', async () => {
    const fetchMock = vi.fn(async (url: unknown) =>
      String(url).includes('/user/workspaces')
        ? jsonResponse({ values: [{ slug: 'octo' }] })
        : jsonResponse({ values: [bbRepo('a'), bbRepo('b'), bbRepo('c'), bbRepo('d')] })
    )
    vi.stubGlobal('fetch', fetchMock)
    const page = await bitbucketClient.listRepos(
      BITBUCKET_API_BASE,
      account,
      'tok',
      'pat',
      repoRequest({ cursor: '1', perPage: 2 })
    )
    expect(page.items.map(r => r.name)).toEqual(['b', 'c'])
    expect(page.nextCursor).toBe('3')
  })

  it('lists owners from /user/workspaces', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ values: [{ slug: 'team', name: 'The Team' }] }))
    )
    const owners = await bitbucketClient.listOwners(BITBUCKET_API_BASE, account, 'tok', 'pat')
    expect(owners).toEqual([{ name: 'team', displayName: 'The Team', kind: 'organization' }])
  })

  it('creates in the first workspace when no owner is given', async () => {
    const fetchMock = vi.fn(async (url: unknown) =>
      String(url).includes('/user/workspaces')
        ? jsonResponse({ values: [{ slug: 'octo' }] })
        : jsonResponse(bbRepo('repo'))
    )
    vi.stubGlobal('fetch', fetchMock)
    const request: CreateRepoRequest = {
      owner: '',
      name: 'repo',
      description: '',
      isPrivate: false
    }
    const created = await bitbucketClient.createRepo(
      BITBUCKET_API_BASE,
      account,
      'tok',
      'pat',
      request
    )
    expect(created.fullName).toBe('octo/repo')
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/repositories/octo/repo'),
      expect.objectContaining({ method: 'POST' })
    )
  })

  it('rejects a malformed fork target before touching the network', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(
      bitbucketClient.forkRepo(BITBUCKET_API_BASE, account, 'tok', 'pat', 'no-slash')
    ).rejects.toThrow(/expected workspace\/repo/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('forks into the first workspace via /repositories/{owner}/{repo}/forks', async () => {
    const fetchMock = vi.fn(async (url: unknown) =>
      String(url).includes('/user/workspaces')
        ? jsonResponse({ values: [{ slug: 'octo' }] })
        : jsonResponse(bbRepo('repo'))
    )
    vi.stubGlobal('fetch', fetchMock)
    const fork = await bitbucketClient.forkRepo(
      BITBUCKET_API_BASE,
      account,
      'tok',
      'pat',
      'up/repo'
    )
    expect(fork.fullName).toBe('octo/repo')
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/repositories/up/repo/forks'),
      expect.objectContaining({ method: 'POST' })
    )
  })
})