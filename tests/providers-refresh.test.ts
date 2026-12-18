import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const httpMocks = vi.hoisted(() => ({ apiFetch: vi.fn() }))

vi.mock('../src/main/providers/http', async () => {
  const actual = await import('../src/main/providers/http')
  return { ...actual, apiFetch: httpMocks.apiFetch }
})

import {
  bitbucketRefreshToken,
  githubRefreshToken,
  giteaRefreshToken,
  gitlabRefreshToken
} from '../src/main/providers/refresh'
import { clientFor, normalizeProviderApiBase } from '../src/main/providers/clients'
import { bitbucketClient } from '../src/main/providers/bitbucket'
import { githubClient } from '../src/main/providers/github'
import { giteaClient } from '../src/main/providers/gitea'
import { gitlabClient } from '../src/main/providers/gitlab'
import type { AccountCredential } from '../src/main/accounts'

const NOW = 1_000_000_000_000

function credential(): AccountCredential {
  return { token: 'old', refreshToken: 'rt', expiresAt: 123, clientId: 'mc' }
}

function ok(json: Record<string, unknown>): { ok: boolean; json: Record<string, unknown> } {
  return { ok: true, json }
}

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(NOW)
})

afterEach(() => {
  vi.restoreAllMocks()
  httpMocks.apiFetch.mockReset()
})

describe('gitlabRefreshToken', () => {
  it('mints a new credential from the refresh response', async () => {
    httpMocks.apiFetch.mockResolvedValue(
      ok({ access_token: 'new', expires_in: 3600, refresh_token: 'rt2' })
    )
    const result = await gitlabRefreshToken('https://gl.example.com', 'cid', credential())
    expect(result).toEqual({
      token: 'new',
      refreshToken: 'rt2',
      expiresAt: NOW + 3_600_000,
      clientId: 'mc'
    })
    expect(httpMocks.apiFetch).toHaveBeenCalledWith('https://gl.example.com/oauth/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json'
      },
      body: 'grant_type=refresh_token&client_id=cid&refresh_token=rt'
    })
  })

  it('keeps the old refresh token and defaults the lifetime', async () => {
    httpMocks.apiFetch.mockResolvedValue(ok({ access_token: 'new' }))
    const result = await gitlabRefreshToken('https://gl.example.com', 'cid', credential())
    expect(result?.refreshToken).toBe('rt')
    expect(result?.expiresAt).toBe(NOW + 7_200_000)
  })

  it('refuses without a client id or refresh token', async () => {
    expect(await gitlabRefreshToken('https://gl.example.com', '', credential())).toBeNull()
    expect(
      await gitlabRefreshToken('https://gl.example.com', 'cid', { ...credential(), refreshToken: null })
    ).toBeNull()
    expect(httpMocks.apiFetch).not.toHaveBeenCalled()
  })

  it('returns null on a rejected, empty or broken response', async () => {
    httpMocks.apiFetch.mockResolvedValue({ ok: false, json: {} })
    expect(await gitlabRefreshToken('https://gl.example.com', 'cid', credential())).toBeNull()
    httpMocks.apiFetch.mockResolvedValue(ok({}))
    expect(await gitlabRefreshToken('https://gl.example.com', 'cid', credential())).toBeNull()
    httpMocks.apiFetch.mockRejectedValue(new Error('offline'))
    expect(await gitlabRefreshToken('https://gl.example.com', 'cid', credential())).toBeNull()
  })
})

describe('githubRefreshToken', () => {
  it('posts to the site root and keeps the old expiry when none is given', async () => {
    httpMocks.apiFetch.mockResolvedValue(ok({ access_token: 'new' }))
    const result = await githubRefreshToken('https://github.com', 'cid', credential())
    expect(httpMocks.apiFetch.mock.calls[0][0]).toBe('https://github.com/login/oauth/access_token')
    expect(result).toEqual({
      token: 'new',
      refreshToken: 'rt',
      expiresAt: 123,
      clientId: 'mc'
    })
  })

  it('applies an explicit expiry', async () => {
    httpMocks.apiFetch.mockResolvedValue(ok({ access_token: 'new', expires_in: 60, refresh_token: 'rt2' }))
    const result = await githubRefreshToken('https://github.com', 'cid', credential())
    expect(result?.expiresAt).toBe(NOW + 60_000)
    expect(result?.refreshToken).toBe('rt2')
  })

  it('refuses without a client id and swallows failures', async () => {
    expect(await githubRefreshToken('https://github.com', '', credential())).toBeNull()
    httpMocks.apiFetch.mockRejectedValue(new Error('offline'))
    expect(await githubRefreshToken('https://github.com', 'cid', credential())).toBeNull()
  })
})

describe('giteaRefreshToken', () => {
  it('understands both snake and camel case response fields', async () => {
    httpMocks.apiFetch.mockResolvedValue(
      ok({ accessToken: 'new', expiresIn: 60, refreshToken: 'rt2' })
    )
    const result = await giteaRefreshToken('https://gitea.example.com', 'cid', credential())
    expect(httpMocks.apiFetch.mock.calls[0][0]).toBe(
      'https://gitea.example.com/login/oauth/access_token'
    )
    expect(result).toEqual({
      token: 'new',
      refreshToken: 'rt2',
      expiresAt: NOW + 60_000,
      clientId: 'mc'
    })
  })

  it('keeps old values when the response is bare', async () => {
    httpMocks.apiFetch.mockResolvedValue(ok({ access_token: 'new' }))
    const result = await giteaRefreshToken('https://gitea.example.com', 'cid', credential())
    expect(result?.refreshToken).toBe('rt')
    expect(result?.expiresAt).toBe(123)
  })

  it('refuses without a client id', async () => {
    expect(await giteaRefreshToken('https://gitea.example.com', '', credential())).toBeNull()
    expect(httpMocks.apiFetch).not.toHaveBeenCalled()
  })
})

describe('bitbucketRefreshToken', () => {
  it('authenticates with basic credentials and the fixed endpoint', async () => {
    httpMocks.apiFetch.mockResolvedValue(ok({ access_token: 'new' }))
    const result = await bitbucketRefreshToken('cid', 'sec', credential())
    const [url, init] = httpMocks.apiFetch.mock.calls[0]
    expect(url).toBe('https://bitbucket.org/site/oauth2/access_token')
    const headers = (init as { headers: Record<string, string> }).headers
    expect(headers.Authorization).toBe(
      `Basic ${Buffer.from('cid:sec', 'utf8').toString('base64')}`
    )
    expect(result?.token).toBe('new')
    expect(result?.expiresAt).toBe(NOW + 7_200_000)
  })

  it('refuses without a client id, secret or refresh token', async () => {
    expect(await bitbucketRefreshToken('', 'sec', credential())).toBeNull()
    expect(await bitbucketRefreshToken('cid', '', credential())).toBeNull()
    expect(
      await bitbucketRefreshToken('cid', 'sec', { ...credential(), refreshToken: null })
    ).toBeNull()
    expect(httpMocks.apiFetch).not.toHaveBeenCalled()
  })
})

describe('client registry', () => {
  it('maps providers to their client objects', () => {
    expect(clientFor('github')).toBe(githubClient)
    expect(clientFor('gitlab')).toBe(gitlabClient)
    expect(clientFor('gitea')).toBe(giteaClient)
    expect(clientFor('bitbucket')).toBe(bitbucketClient)
  })

  it('delegates api base normalization per provider', () => {
    expect(normalizeProviderApiBase('github', 'https://github.com')).toBe('https://api.github.com')
    expect(normalizeProviderApiBase('github', undefined)).toBe('https://api.github.com')
    expect(normalizeProviderApiBase('gitlab', 'https://gitlab.com')).toContain('gitlab.com')
    expect(normalizeProviderApiBase('gitea', 'https://gitea.example.com')).toContain('gitea.example.com')
    expect(normalizeProviderApiBase('bitbucket', 'https://bitbucket.org')).toContain('bitbucket.org')
  })
})