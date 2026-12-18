import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  getRemoteUrl: vi.fn(),
  execGitWithTokenRetry: vi.fn(),
  execGit: vi.fn(),
  listAccounts: vi.fn(),
  getAccountToken: vi.fn(),
  coveringAccountForRemote: vi.fn(),
  accountRepoHost: vi.fn(),
  listGiteaPullRequests: vi.fn()
}))

vi.mock('../src/main/providers/http', async () => {
  const actual = await import('../src/main/providers/http')
  return { ...actual, apiFetch: m.apiFetch }
})

vi.mock('../src/main/git/sync', () => ({
  getRemoteUrl: m.getRemoteUrl,
  execGitWithTokenRetry: m.execGitWithTokenRetry
}))

vi.mock('../src/main/git/exec', () => ({
  execGit: m.execGit,
  GitExecError: class extends Error {}
}))

vi.mock('../src/main/accounts', () => ({
  listAccounts: m.listAccounts,
  getAccountToken: m.getAccountToken,
  coveringAccountForRemote: m.coveringAccountForRemote,
  accountRepoHost: m.accountRepoHost
}))

vi.mock('../src/main/providers/gitea', () => ({
  listGiteaPullRequests: m.listGiteaPullRequests
}))

import {
  getCheckRuns,
  getIssueDetail,
  listIssues,
  listMentionables,
  listPullRequests,
  listRulesets,
  listSecretAlerts,
  mapRulesets,
  postIssueComment
} from '../src/main/github-api'

function githubAccount(): { id: string; provider: string; apiBase: string; login: string } {
  return { id: 'g1', provider: 'github', apiBase: 'https://api.github.com', login: 'octo' }
}

function giteaAccount(): { id: string; provider: string; apiBase: string; login: string } {
  return { id: 'g2', provider: 'gitea', apiBase: 'https://gitea.example.com', login: 'ga' }
}

function ok(json: unknown, text = ''): { ok: boolean; status: number; json: unknown; text: string } {
  return { ok: true, status: 200, json, text }
}

function fail(status: number, json: unknown, text = ''): {
  ok: boolean
  status: number
  json: unknown
  text: string
} {
  return { ok: false, status, json, text }
}

function prRecord(): Record<string, unknown> {
  return {
    number: 7,
    title: 'PR seven',
    html_url: 'https://github.com/o/r/pull/7',
    head: { ref: 'feature', repo: { full_name: 'fork/r', clone_url: 'https://github.com/fork/r.git' } },
    base: { ref: 'main' },
    user: { login: 'dev' },
    draft: false,
    updated_at: '2026-01-02T00:00:00Z',
    mergeable: true
  }
}

function issueRecord(): Record<string, unknown> {
  return {
    number: 3,
    title: 'Issue three',
    html_url: 'https://github.com/o/r/issues/3',
    user: { login: 'rep' },
    labels: [{ name: 'bug' }],
    updated_at: '2026-01-03T00:00:00Z'
  }
}

function checkRun(name = 'ci'): Record<string, unknown> {
  return { name, status: 'completed', conclusion: 'success', html_url: `http://run/${name}` }
}

function urlsFetched(): string[] {
  return m.apiFetch.mock.calls.map(call => String(call[0]))
}

beforeEach(() => {
  m.apiFetch.mockReset()
  m.getRemoteUrl.mockReset()
  m.execGitWithTokenRetry.mockReset()
  m.execGit.mockReset()
  m.listAccounts.mockReset()
  m.getAccountToken.mockReset()
  m.coveringAccountForRemote.mockReset()
  m.accountRepoHost.mockReset()
  m.listGiteaPullRequests.mockReset()
  m.getRemoteUrl.mockResolvedValue('https://github.com/o/r.git')
  m.listAccounts.mockResolvedValue([githubAccount()])
  m.getAccountToken.mockResolvedValue('tok')
  m.coveringAccountForRemote.mockResolvedValue(null)
  m.accountRepoHost.mockImplementation((account: { provider: string; login: string }) =>
    account.provider === 'github' ? 'github.com' : account.login
  )
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('repo context errors', () => {
  it('requires a browsable remote', async () => {
    m.getRemoteUrl.mockResolvedValue('not a url')
    await expect(listIssues('/repo')).rejects.toThrow(/No browsable URL/)
  })

  it('requires a GitHub account', async () => {
    m.listAccounts.mockResolvedValue([])
    await expect(listIssues('/repo')).rejects.toThrow(/Sign in to GitHub/)
  })

  it('requires a usable token', async () => {
    m.getAccountToken.mockResolvedValue(null)
    await expect(listIssues('/repo')).rejects.toThrow(
      'The GitHub account "octo" has no usable token — reconnect it in Settings ▸ Accounts.'
    )
  })

  it('surfaces 401 and 404 responses with guidance', async () => {
    m.apiFetch.mockResolvedValue(fail(401, {}, ''))
    await expect(listIssues('/repo')).rejects.toThrow(
      'The GitHub token expired or was revoked — reconnect the account in Settings ▸ Accounts.'
    )
    m.apiFetch.mockResolvedValue(fail(404, {}, ''))
    await expect(listIssues('/repo')).rejects.toThrow(
      /GitHub returned 404 for \/repos\/o\/r\/issues.*private/
    )
  })

  it('surfaces other HTTP failures', async () => {
    m.apiFetch.mockResolvedValue(fail(400, { message: 'bad' }, ''))
    await expect(listIssues('/repo')).rejects.toThrow('GitHub returned HTTP 400: bad')
  })
})

describe('listIssues', () => {
  it('maps issues and drops pull requests and junk', async () => {
    m.apiFetch.mockResolvedValue(
      ok([issueRecord(), { number: 9, title: 'PR', html_url: 'http://x', pull_request: {} }, 'junk'])
    )
    const issues = await listIssues('/repo')
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ number: 3, title: 'Issue three', author: 'rep', labels: ['bug'] })
    expect(urlsFetched()[0]).toContain('/repos/o/r/issues?state=open&per_page=50&sort=updated&direction=desc&page=1')
  })

  it('caps the result at fifty issues', async () => {
    const batch = Array.from({ length: 50 }, (_, i) => ({
      number: i,
      title: `t${i}`,
      html_url: `http://x/${i}`
    }))
    m.apiFetch.mockResolvedValue(ok(batch))
    const issues = await listIssues('/repo')
    expect(issues).toHaveLength(50)
    expect(m.apiFetch).toHaveBeenCalledTimes(1)
  })
})

describe('listPullRequests', () => {
  it('lists mapped GitHub pull requests', async () => {
    m.apiFetch.mockResolvedValue(ok([prRecord(), 'junk']))
    const pulls = await listPullRequests('/repo')
    expect(pulls).toHaveLength(1)
    expect(pulls[0]).toMatchObject({
      number: 7,
      title: 'PR seven',
      author: 'dev',
      headRef: 'feature',
      headRepoFullName: 'fork/r',
      headCloneUrl: 'https://github.com/fork/r.git',
      baseRef: 'main',
      draft: false,
      mergeable: true
    })
    expect(urlsFetched()[0]).toContain(
      '/repos/o/r/pulls?state=open&sort=updated&direction=desc&per_page=50&page=1'
    )
  })

  it('routes Gitea remotes to the Gitea client', async () => {
    m.getRemoteUrl.mockResolvedValue('https://gitea.example.com/o/r.git')
    m.coveringAccountForRemote.mockResolvedValue(giteaAccount())
    m.getAccountToken.mockResolvedValue('gtok')
    const giteaPulls = [{ number: 1, title: 'gp' }]
    m.listGiteaPullRequests.mockResolvedValue(giteaPulls)
    const pulls = await listPullRequests('/repo')
    expect(pulls).toBe(giteaPulls)
    expect(m.listGiteaPullRequests).toHaveBeenCalledWith(
      'https://gitea.example.com',
      'gtok',
      'o/r'
    )
  })

  it('requires a browsable remote and a token for Gitea', async () => {
    m.getRemoteUrl.mockResolvedValue('not a url')
    m.coveringAccountForRemote.mockResolvedValue(giteaAccount())
    await expect(listPullRequests('/repo')).rejects.toThrow(/No browsable URL/)
    m.getRemoteUrl.mockResolvedValue('https://gitea.example.com/o/r.git')
    m.getAccountToken.mockResolvedValue(null)
    await expect(listPullRequests('/repo')).rejects.toThrow(
      'The Gitea account "ga" has no usable token — reconnect it in Settings ▸ Accounts.'
    )
  })
})

describe('getCheckRuns', () => {
  it('merges check runs with legacy statuses', async () => {
    m.apiFetch.mockImplementation((url: string) => {
      if (url.includes('/status')) {
        return Promise.resolve(
          ok({ contexts: [{ context: 'legacy', state: 'success', target_url: 'http://legacy' }] })
        )
      }
      return Promise.resolve(ok({ check_runs: [checkRun()], total_count: 1 }))
    })
    const runs = await getCheckRuns('/repo', 'main')
    expect(runs.map(run => run.name)).toEqual(['ci', 'legacy'])
    expect(runs[0]).toMatchObject({ status: 'completed', conclusion: 'success' })
  })

  it('tolerates a failing status endpoint', async () => {
    m.apiFetch.mockImplementation((url: string) => {
      if (url.includes('/status')) return Promise.reject(new Error('boom'))
      return Promise.resolve(ok({ check_runs: [checkRun()], total_count: 1 }))
    })
    const runs = await getCheckRuns('/repo', 'main')
    expect(runs.map(run => run.name)).toEqual(['ci'])
  })

  it('follows check-run pagination', async () => {
    const pageOne = Array.from({ length: 100 }, (_, i) => checkRun(`r${i}`))
    const pageTwo = Array.from({ length: 50 }, (_, i) => checkRun(`r${100 + i}`))
    m.apiFetch.mockImplementation((url: string) => {
      if (url.includes('/status')) return Promise.resolve(ok({ contexts: [] }))
      return Promise.resolve(ok({ check_runs: url.endsWith('page=1') ? pageOne : pageTwo, total_count: 150 }))
    })
    const runs = await getCheckRuns('/repo', 'main')
    expect(runs).toHaveLength(150)
  })
})

describe('getIssueDetail', () => {
  it('loads the issue with its comments', async () => {
    m.apiFetch.mockImplementation((url: string) => {
      if (url.includes('/comments')) {
        return Promise.resolve(
          ok([
            { user: { login: 'c1' }, body: 'hi', created_at: '2026-01-02T00:00:00Z' },
            'junk'
          ])
        )
      }
      return Promise.resolve(
        ok({
          title: 'T',
          body: 'B',
          user: { login: 'u' },
          state: 'open',
          html_url: 'http://x',
          created_at: '2026-01-01T00:00:00Z',
          comments: 2
        })
      )
    })
    const detail = await getIssueDetail('/repo', 5)
    expect(detail).toEqual({
      number: 5,
      title: 'T',
      body: 'B',
      author: 'u',
      state: 'open',
      htmlUrl: 'http://x',
      createdAt: '2026-01-01T00:00:00Z',
      isPullRequest: false,
      comments: [
        { author: 'c1', body: 'hi', createdAt: '2026-01-02T00:00:00Z' },
        { author: 'ghost', body: '', createdAt: '' }
      ]
    })
  })

  it('skips comment pages when there are none and flags pull requests', async () => {
    m.apiFetch.mockResolvedValue(
      ok({
        title: 'P',
        body: '',
        user: null,
        state: 'closed',
        html_url: 'http://y',
        created_at: '2026-01-04T00:00:00Z',
        comments: 0,
        pull_request: {}
      })
    )
    const detail = await getIssueDetail('/repo', 6)
    expect(detail.title).toBe('P')
    expect(detail.author).toBe('ghost')
    expect(detail.isPullRequest).toBe(true)
    expect(detail.comments).toEqual([])
    expect(m.apiFetch).toHaveBeenCalledTimes(1)
  })

  it('falls back to the issue number for a missing title', async () => {
    m.apiFetch.mockResolvedValue(ok({ comments: 0 }))
    const detail = await getIssueDetail('/repo', 8)
    expect(detail.title).toBe('#8')
    expect(detail.body).toBe('')
  })
})

describe('postIssueComment', () => {
  it('posts the comment body and maps the reply', async () => {
    m.apiFetch.mockResolvedValue(
      ok({ user: { login: 'me' }, created_at: '2026-02-02T00:00:00Z' })
    )
    const comment = await postIssueComment('/repo', 5, 'hey')
    expect(comment).toEqual({ author: 'me', body: 'hey', createdAt: '2026-02-02T00:00:00Z' })
    const [url, init] = m.apiFetch.mock.calls[0]
    expect(String(url)).toContain('/repos/o/r/issues/5/comments')
    expect((init as { method: string }).method).toBe('POST')
    expect((init as { body: string }).body).toBe('{"body":"hey"}')
  })

  it('surfaces an expired token on post', async () => {
    m.apiFetch.mockResolvedValue(fail(401, {}, ''))
    await expect(postIssueComment('/repo', 5, 'hey')).rejects.toThrow(
      'The GitHub token expired or was revoked — reconnect the account in Settings ▸ Accounts.'
    )
  })

  it('surfaces other post failures', async () => {
    m.apiFetch.mockResolvedValue(fail(422, { message: 'nope' }, ''))
    await expect(postIssueComment('/repo', 5, 'hey')).rejects.toThrow(
      'GitHub rejected the query (422): nope'
    )
  })
})

describe('mentionables, secret alerts and rulesets', () => {
  it('lists collaborator logins and swallows failures', async () => {
    m.apiFetch.mockResolvedValue(ok([{ login: 'a' }, { login: 'b' }, 'junk']))
    expect(await listMentionables('/repo')).toEqual(['a', 'b'])
    m.apiFetch.mockRejectedValue(new Error('boom'))
    expect(await listMentionables('/repo')).toEqual([])
  })

  it('maps secret alerts and explains missing scanning', async () => {
    m.apiFetch.mockResolvedValue(
      ok([
        { number: 1, secret_type: 'github_token', state: 'open', html_url: 'http://s', created_at: '2026-03-03T00:00:00Z' },
        { secret_type: 'no-number' }
      ])
    )
    const alerts = await listSecretAlerts('/repo')
    expect(alerts).toHaveLength(1)
    expect(alerts[0]).toMatchObject({ number: 1, secretType: 'github_token', state: 'open' })
    m.apiFetch.mockResolvedValue(fail(404, {}, ''))
    await expect(listSecretAlerts('/repo')).rejects.toThrow(
      'Secret scanning is not enabled for this repository (or the signed-in account cannot see it).'
    )
  })

  it('rethrows non-permission alert failures', async () => {
    m.apiFetch.mockResolvedValue(fail(500, { message: 'boom' }, ''))
    await expect(listSecretAlerts('/repo')).rejects.toThrow('GitHub returned HTTP 500: boom')
  })

  it('maps rulesets with defaults and explains missing access', async () => {
    m.apiFetch.mockResolvedValue(ok([{ id: 1, name: 'default' }, { id: null, name: 'x' }, { name: 'y' }]))
    const rulesets = await listRulesets('/repo')
    expect(rulesets).toEqual([
      { id: 1, name: 'default', target: 'branch', enforcement: 'active' }
    ])
    m.apiFetch.mockResolvedValue(fail(403, { message: 'no' }, ''))
    await expect(listRulesets('/repo')).rejects.toThrow(
      'Repository rules (rulesets) are not available for this repository or the signed-in account.'
    )
  })
})

describe('mapRulesets', () => {
  it('keeps explicit target and enforcement', () => {
    expect(
      mapRulesets([{ id: 2, name: 'n', target: 'tag', enforcement: 'evaluate' }])
    ).toEqual([{ id: 2, name: 'n', target: 'tag', enforcement: 'evaluate' }])
  })

  it('skips entries without id or name and rejects null entries', () => {
    expect(mapRulesets([{ name: 'x' }, { id: 3 }, 'junk'])).toEqual([])
    expect(() => mapRulesets([null])).toThrow()
  })
})