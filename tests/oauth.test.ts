import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  addAccount: vi.fn(),
  getAccountsConfig: vi.fn(),
  githubValidate: vi.fn(),
  gitlabValidate: vi.fn(),
  giteaValidate: vi.fn(),
  bitbucketValidate: vi.fn(),
  createServer: vi.fn(),
  servers: [] as Array<{
    listening: boolean
    requestHandler: (req: { url: string }, res: CallbackRes) => void
    errorCb: ((err: Error) => void) | undefined
    listen: ReturnType<typeof vi.fn>
    once: ReturnType<typeof vi.fn>
    close: ReturnType<typeof vi.fn>
    closeAllConnections: ReturnType<typeof vi.fn>
  }>
}))

interface CallbackRes {
  writeHead: ReturnType<typeof vi.fn>
  end: ReturnType<typeof vi.fn>
}

vi.mock('../src/main/providers/http', async () => {
  const actual = await import('../src/main/providers/http')
  return { ...actual, apiFetch: m.apiFetch }
})

vi.mock('../src/main/accounts', () => ({
  addAccount: m.addAccount
}))

vi.mock('../src/main/settings', () => ({
  getAccountsConfig: m.getAccountsConfig
}))

vi.mock('../src/main/providers/github', async () => {
  const actual = await import('../src/main/providers/github')
  return { ...actual, githubClient: { validate: m.githubValidate } }
})

vi.mock('../src/main/providers/gitlab', async () => {
  const actual = await import('../src/main/providers/gitlab')
  return { ...actual, gitlabClient: { validate: m.gitlabValidate } }
})

vi.mock('../src/main/providers/gitea', async () => {
  const actual = await import('../src/main/providers/gitea')
  return { ...actual, giteaClient: { validate: m.giteaValidate } }
})

vi.mock('../src/main/providers/bitbucket', async () => {
  const actual = await import('../src/main/providers/bitbucket')
  return { ...actual, bitbucketClient: { validate: m.bitbucketValidate } }
})

vi.mock('http', () => ({
  createServer: m.createServer
}))

type OauthModule = typeof import('../src/main/providers/oauth')

const FIXED = 1_760_000_000_000
let nowMs = FIXED

function freshOauth(): Promise<OauthModule> {
  vi.resetModules()
  return import('../src/main/providers/oauth')
}

function accountsConfig(overrides: Record<string, string> = {}): never {
  return {
    githubClientId: 'ghcid',
    gitlabClientId: 'glcid',
    giteaClientId: 'giteacid',
    bitbucketClientId: 'bbcid',
    bitbucketClientSecret: 'bbsec',
    ...overrides
  } as never
}

function fakeServer(): (typeof m.servers)[number] {
  const server = {
    listening: false,
    requestHandler: undefined as unknown as (req: { url: string }, res: CallbackRes) => void,
    errorCb: undefined as ((err: Error) => void) | undefined,
    listen: vi.fn(),
    once: vi.fn(),
    close: vi.fn(),
    closeAllConnections: vi.fn()
  }
  m.createServer.mockImplementation((handler: (req: { url: string }, res: CallbackRes) => void) => {
    server.requestHandler = handler
    server.listen.mockImplementation((_port: number, _host: string, cb: () => void) => {
      server.listening = true
      queueMicrotask(cb)
    })
    server.once.mockImplementation((event: string, cb: (err: Error) => void) => {
      if (event === 'error') server.errorCb = cb
    })
    m.servers.push(server)
    return server
  })
  return server
}

function identity(): { login: string; displayName: string; avatarUrl: string | null; email: string | null } {
  return { login: 'octo', displayName: 'Octo', avatarUrl: null, email: 'octo@example.com' }
}

function account(): { id: string; login: string; provider: string } {
  return { id: 'acc1', login: 'octo', provider: 'github' }
}

function callbackRes(): CallbackRes {
  return { writeHead: vi.fn(), end: vi.fn() }
}

function fireCallback(url: string): CallbackRes {
  const server = m.servers[m.servers.length - 1]
  const res = callbackRes()
  server.requestHandler({ url }, res)
  return res
}

function stateOf(authorizeUrl: string): string {
  return new URL(authorizeUrl).searchParams.get('state') ?? ''
}

function deviceCodeResponse(overrides: Record<string, unknown> = {}): {
  ok: boolean
  status: number
  json: Record<string, unknown>
  text: string
} {
  return {
    ok: true,
    status: 200,
    json: {
      device_code: 'dc1',
      user_code: 'UC-1234',
      verification_uri: 'https://github.com/login/device',
      interval: 5,
      expires_in: 900,
      ...overrides
    },
    text: ''
  }
}

beforeEach(() => {
  nowMs = FIXED
  vi.spyOn(Date, 'now').mockImplementation(() => nowMs)
  m.servers.length = 0
  m.apiFetch.mockReset()
  m.addAccount.mockReset()
  m.getAccountsConfig.mockReset()
  m.githubValidate.mockReset()
  m.gitlabValidate.mockReset()
  m.giteaValidate.mockReset()
  m.bitbucketValidate.mockReset()
  m.createServer.mockReset()
  fakeServer()
  m.getAccountsConfig.mockResolvedValue(accountsConfig())
  m.addAccount.mockResolvedValue(account())
  m.githubValidate.mockResolvedValue(identity())
  m.gitlabValidate.mockResolvedValue(identity())
  m.giteaValidate.mockResolvedValue(identity())
  m.bitbucketValidate.mockResolvedValue(identity())
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('beginSignIn — GitHub device flow', () => {
  it('starts the device challenge with the cloud root', async () => {
    const oauth = await freshOauth()
    m.apiFetch.mockResolvedValue(deviceCodeResponse())
    const challenge = await oauth.beginSignIn('github')
    expect(challenge).toMatchObject({
      kind: 'github-device',
      userCode: 'UC-1234',
      verificationUrl: 'https://github.com/login/device',
      expiresAt: FIXED + 900_000,
      intervalMs: 5000
    })
    const [url, init] = m.apiFetch.mock.calls[0]
    expect(url).toBe('https://github.com/login/device/code')
    expect((init as { body: string }).body).toBe('client_id=ghcid&scope=repo')
  })

  it('falls back to default interval and expiry', async () => {
    const oauth = await freshOauth()
    m.apiFetch.mockResolvedValue(deviceCodeResponse({ interval: 0, expires_in: -1 }))
    const challenge = await oauth.beginSignIn('github')
    const device = challenge as { intervalMs: number; expiresAt: number }
    expect(device.intervalMs).toBe(5000)
    expect(device.expiresAt).toBe(FIXED + 900_000)
  })

  it('refuses to start when the client id is empty', async () => {
    const oauth = await freshOauth()
    m.getAccountsConfig.mockResolvedValue(accountsConfig({ githubClientId: '' }))
    await expect(oauth.beginSignIn('github')).rejects.toThrow(/Enable Device Flow/)
    expect(m.apiFetch).not.toHaveBeenCalled()
  })

  it('surfaces a refused device start with the status', async () => {
    const oauth = await freshOauth()
    m.apiFetch.mockResolvedValue({ ok: false, status: 400, json: {}, text: '' })
    await expect(oauth.beginSignIn('github')).rejects.toThrow(/HTTP 400/)
  })

  it('rejects an unreadable device response', async () => {
    const oauth = await freshOauth()
    m.apiFetch.mockResolvedValue(deviceCodeResponse({ user_code: null }))
    await expect(oauth.beginSignIn('github')).rejects.toThrow(
      'GitHub returned an unreadable device-code response.'
    )
  })
})

describe('beginSignIn — browser providers', () => {
  it('starts the GitLab PKCE challenge on the callback server', async () => {
    const oauth = await freshOauth()
    const challenge = await oauth.beginSignIn('gitlab')
    expect(challenge.kind).toBe('gitlab-browser')
    const url = (challenge as { authorizeUrl: string }).authorizeUrl
    expect(url).toContain('https://gitlab.com/oauth/authorize')
    expect(url).toContain('client_id=glcid')
    expect(url).toContain('code_challenge_method=S256')
    expect(stateOf(url)).toMatch(/^[0-9a-f]{32}$/)
    expect(m.createServer).toHaveBeenCalledTimes(1)
    const server = m.servers[0]
    expect(server.listening).toBe(true)
    expect(server.listen).toHaveBeenCalledWith(8765, '127.0.0.1', expect.any(Function))
  })

  it('strips api paths from a custom GitLab instance', async () => {
    const oauth = await freshOauth()
    const challenge = await oauth.beginSignIn('gitlab', 'https://gl.example.com/api/v4')
    const url = (challenge as { authorizeUrl: string }).authorizeUrl
    expect(url.startsWith('https://gl.example.com/oauth/authorize')).toBe(true)
    expect(url).not.toContain('api/v4')
  })

  it('requires a GitLab application id', async () => {
    const oauth = await freshOauth()
    m.getAccountsConfig.mockResolvedValue(accountsConfig({ gitlabClientId: '' }))
    await expect(oauth.beginSignIn('gitlab')).rejects.toThrow(
      /GitLab browser sign-in needs an application id/
    )
  })

  it('starts the Gitea PKCE challenge', async () => {
    const oauth = await freshOauth()
    const challenge = await oauth.beginSignIn('gitea')
    const url = (challenge as { authorizeUrl: string }).authorizeUrl
    expect(url.startsWith('https://gitea.com/login/oauth/authorize')).toBe(true)
    expect(url).toContain('client_id=giteacid')
    expect(stateOf(url)).toMatch(/^[0-9a-f]{32}$/)
  })

  it('requires a Gitea client id', async () => {
    const oauth = await freshOauth()
    m.getAccountsConfig.mockResolvedValue(accountsConfig({ giteaClientId: '' }))
    await expect(oauth.beginSignIn('gitea')).rejects.toThrow(
      /Gitea browser sign-in needs an OAuth2 application client id/
    )
  })

  it('starts the Bitbucket challenge with key and secret', async () => {
    const oauth = await freshOauth()
    const challenge = await oauth.beginSignIn('bitbucket')
    const url = (challenge as { authorizeUrl: string }).authorizeUrl
    expect(url.startsWith('https://bitbucket.org/site/oauth2/authorize')).toBe(true)
    expect(url).toContain('client_id=bbcid')
    expect(stateOf(url)).toMatch(/^[0-9a-f]{32}$/)
  })

  it('requires a Bitbucket key and secret', async () => {
    const oauth = await freshOauth()
    m.getAccountsConfig.mockResolvedValue(accountsConfig({ bitbucketClientSecret: '' }))
    await expect(oauth.beginSignIn('bitbucket')).rejects.toThrow(
      /Bitbucket browser sign-in needs an OAuth consumer Key and Secret/
    )
    m.getAccountsConfig.mockResolvedValue(accountsConfig({ bitbucketClientId: '' }))
    await expect(oauth.beginSignIn('bitbucket')).rejects.toThrow(
      /Bitbucket browser sign-in needs an OAuth consumer Key and Secret/
    )
  })

  it('reports a port it cannot listen on', async () => {
    const oauth = await freshOauth()
    m.createServer.mockImplementation((handler: (req: { url: string }, res: CallbackRes) => void) => {
      const server: (typeof m.servers)[number] = {
        listening: false,
        requestHandler: handler,
        errorCb: undefined,
        listen: vi.fn(() => undefined),
        once: vi.fn((event: string, cb: (err: Error) => void) => {
          if (event === 'error') server.errorCb = cb
        }),
        close: vi.fn(),
        closeAllConnections: vi.fn()
      }
      m.servers.push(server)
      return server
    })
    const pending = oauth.beginSignIn('gitlab')
    await new Promise(resolveImmediate => setImmediate(resolveImmediate))
    m.servers[0].errorCb?.(new Error('EADDRINUSE'))
    await expect(pending).rejects.toThrow(/Could not listen on 127\.0\.0\.1:8765/)
  })

  it('closes a previous challenge for the same provider', async () => {
    const oauth = await freshOauth()
    const first = await oauth.beginSignIn('gitlab')
    const second = await oauth.beginSignIn('gitlab')
    await expect(oauth.pollSignIn(first.requestId)).resolves.toMatchObject({
      status: 'failed',
      message: expect.stringContaining('no longer pending')
    })
    await expect(oauth.pollSignIn(second.requestId)).resolves.toMatchObject({ status: 'pending' })
  })
})

describe('pollSignIn — GitHub device', () => {
  async function beginDevice(oauth: OauthModule): Promise<{ requestId: string }> {
    m.apiFetch.mockResolvedValue(deviceCodeResponse())
    const challenge = await oauth.beginSignIn('github')
    return { requestId: challenge.requestId }
  }

  it('waits for the poll interval before touching the network', async () => {
    const oauth = await freshOauth()
    const { requestId } = await beginDevice(oauth)
    await expect(oauth.pollSignIn(requestId)).resolves.toEqual({ status: 'pending' })
    expect(m.apiFetch).toHaveBeenCalledTimes(1)
  })

  it('stays pending on authorization_pending and slow_down', async () => {
    const oauth = await freshOauth()
    const { requestId } = await beginDevice(oauth)
    nowMs += 5000
    m.apiFetch.mockResolvedValue({ ok: true, status: 200, json: { error: 'authorization_pending' }, text: '' })
    await expect(oauth.pollSignIn(requestId)).resolves.toEqual({ status: 'pending' })
    nowMs += 5000
    m.apiFetch.mockResolvedValue({ ok: true, status: 200, json: { error: 'slow_down' }, text: '' })
    await expect(oauth.pollSignIn(requestId)).resolves.toEqual({ status: 'pending' })
    nowMs += 5000
    m.apiFetch.mockResolvedValue({ ok: true, status: 200, json: { error: 'authorization_pending' }, text: '' })
    await expect(oauth.pollSignIn(requestId)).resolves.toEqual({ status: 'pending' })
    const tokenCalls = m.apiFetch.mock.calls.filter(call =>
      String(call[0]).includes('access_token')
    )
    expect(tokenCalls.length).toBe(2)
  })

  it('fails on expired_token and access_denied', async () => {
    const oauth = await freshOauth()
    const first = await beginDevice(oauth)
    nowMs += 5000
    m.apiFetch.mockResolvedValue({ ok: true, status: 200, json: { error: 'expired_token' }, text: '' })
    await expect(oauth.pollSignIn(first.requestId)).resolves.toMatchObject({
      status: 'failed',
      message: 'The device code expired before it was used. Start sign-in again.'
    })

    const second = await beginDevice(oauth)
    nowMs += 5000
    m.apiFetch.mockResolvedValue({ ok: true, status: 200, json: { error: 'access_denied' }, text: '' })
    await expect(oauth.pollSignIn(second.requestId)).resolves.toMatchObject({
      status: 'failed',
      message: 'GitHub denied the sign-in. Start it again and approve the request.'
    })
  })

  it('surfaces unknown device errors with their description', async () => {
    const oauth = await freshOauth()
    const { requestId } = await beginDevice(oauth)
    nowMs += 5000
    m.apiFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: { error: 'bad_verifier', error_description: 'verifier mismatch' },
      text: ''
    })
    await expect(oauth.pollSignIn(requestId)).resolves.toMatchObject({
      status: 'failed',
      message: 'verifier mismatch'
    })
  })

  it('falls back to the raw error code without a description', async () => {
    const oauth = await freshOauth()
    const { requestId } = await beginDevice(oauth)
    nowMs += 5000
    m.apiFetch.mockResolvedValue({ ok: true, status: 200, json: { error: 'bad_verifier' }, text: '' })
    await expect(oauth.pollSignIn(requestId)).resolves.toMatchObject({
      status: 'failed',
      message: 'GitHub refused sign-in (bad_verifier).'
    })
  })

  it('treats a network failure as pending', async () => {
    const oauth = await freshOauth()
    const { requestId } = await beginDevice(oauth)
    nowMs += 5000
    m.apiFetch.mockRejectedValue(new Error('offline'))
    await expect(oauth.pollSignIn(requestId)).resolves.toEqual({ status: 'pending' })
  })

  it('signs in with the device token and closes the entry', async () => {
    const oauth = await freshOauth()
    const { requestId } = await beginDevice(oauth)
    nowMs += 5000
    m.apiFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: { access_token: 'tok', refresh_token: 'rt', expires_in: 3600 },
      text: ''
    })
    const status = await oauth.pollSignIn(requestId)
    expect(status).toMatchObject({ status: 'signed-in' })
    expect(m.githubValidate).toHaveBeenCalledWith('https://api.github.com', 'tok', 'oauth')
    expect(m.addAccount).toHaveBeenCalledWith({
      provider: 'github',
      apiBase: 'https://api.github.com',
      authKind: 'oauth',
      identity: identity(),
      credential: {
        token: 'tok',
        refreshToken: 'rt',
        expiresAt: FIXED + 5000 + 3_600_000,
        clientId: 'ghcid'
      }
    })
    await expect(oauth.pollSignIn(requestId)).resolves.toMatchObject({
      status: 'failed',
      message: expect.stringContaining('no longer pending')
    })
  })

  it('keeps a null expiry when none is given', async () => {
    const oauth = await freshOauth()
    const { requestId } = await beginDevice(oauth)
    nowMs += 5000
    m.apiFetch.mockResolvedValue({ ok: true, status: 200, json: { access_token: 'tok' }, text: '' })
    await oauth.pollSignIn(requestId)
    const credential = m.addAccount.mock.calls[0][0].credential as { expiresAt: number | null }
    expect(credential.expiresAt).toBeNull()
  })

  it('fails when GitHub returns no access token', async () => {
    const oauth = await freshOauth()
    const { requestId } = await beginDevice(oauth)
    nowMs += 5000
    m.apiFetch.mockResolvedValue({ ok: true, status: 200, json: {}, text: '' })
    await expect(oauth.pollSignIn(requestId)).resolves.toMatchObject({
      status: 'failed',
      message: 'GitHub returned no access token.'
    })
  })

  it('expires the challenge after its window', async () => {
    const oauth = await freshOauth()
    const { requestId } = await beginDevice(oauth)
    nowMs += 901_000
    await expect(oauth.pollSignIn(requestId)).resolves.toMatchObject({
      status: 'failed',
      message: 'The sign-in expired before it was approved. Start it again.'
    })
  })

  it('reports unknown request ids', async () => {
    const oauth = await freshOauth()
    await expect(oauth.pollSignIn('missing')).resolves.toMatchObject({
      status: 'failed',
      message: 'This sign-in is no longer pending — start it again.'
    })
  })
})

describe('pollSignIn — browser callbacks', () => {
  async function beginGitLab(oauth: OauthModule): Promise<{ requestId: string; state: string }> {
    const challenge = await oauth.beginSignIn('gitlab')
    const url = (challenge as { authorizeUrl: string }).authorizeUrl
    return { requestId: challenge.requestId, state: stateOf(url) }
  }

  it('stays pending until the callback delivers a code', async () => {
    const oauth = await freshOauth()
    const { requestId } = await beginGitLab(oauth)
    await expect(oauth.pollSignIn(requestId)).resolves.toEqual({ status: 'pending' })
    expect(m.apiFetch).not.toHaveBeenCalled()
  })

  it('exchanges the callback code for a GitLab token', async () => {
    const oauth = await freshOauth()
    const { requestId, state } = await beginGitLab(oauth)
    const res = fireCallback(`/callback?code=CODE123&state=${state}`)
    expect(res.writeHead.mock.calls[0][0]).toBe(200)
    expect(String(res.end.mock.calls[0][0])).toContain('Signed in')
    m.apiFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: { access_token: 'tok', refresh_token: 'rt', expires_in: 7200 },
      text: ''
    })
    const status = await oauth.pollSignIn(requestId)
    expect(status).toMatchObject({ status: 'signed-in' })
    const [url, init] = m.apiFetch.mock.calls[0]
    expect(url).toBe('https://gitlab.com/oauth/token')
    const body = (init as { body: string }).body
    expect(body).toContain('grant_type=authorization_code')
    expect(body).toContain('client_id=glcid')
    expect(body).toContain('code=CODE123')
    expect(body).toContain('redirect_uri=http%3A%2F%2F127.0.0.1%3A8765%2Fcallback')
    expect(m.gitlabValidate).toHaveBeenCalledWith('https://gitlab.com', 'tok', 'oauth')
  })

  it('fails the poll when the callback reported a denial', async () => {
    const oauth = await freshOauth()
    const { requestId, state } = await beginGitLab(oauth)
    fireCallback(`/callback?error=access_denied&error_description=not%20you&state=${state}`)
    await expect(oauth.pollSignIn(requestId)).resolves.toMatchObject({
      status: 'failed',
      message: 'not you'
    })
  })

  it('uses the bare error code without a description', async () => {
    const oauth = await freshOauth()
    const { requestId, state } = await beginGitLab(oauth)
    fireCallback(`/callback?error=denied_err&state=${state}`)
    await expect(oauth.pollSignIn(requestId)).resolves.toMatchObject({
      status: 'failed',
      message: 'denied_err'
    })
  })

  it('denies a callback with an unknown state', async () => {
    const oauth = await freshOauth()
    const { requestId } = await beginGitLab(oauth)
    const res = fireCallback('/callback?code=X&state=unknown')
    expect(res.writeHead.mock.calls[0][0]).toBe(200)
    expect(String(res.end.mock.calls[0][0])).toContain('did not match')
    await expect(oauth.pollSignIn(requestId)).resolves.toEqual({ status: 'pending' })
  })

  it('denies a known state without a code', async () => {
    const oauth = await freshOauth()
    const { requestId, state } = await beginGitLab(oauth)
    fireCallback(`/callback?state=${state}`)
    await expect(oauth.pollSignIn(requestId)).resolves.toMatchObject({
      status: 'failed',
      message: 'The sign-in callback did not match this request.'
    })
  })

  it('answers 404 on other paths', async () => {
    const oauth = await freshOauth()
    await beginGitLab(oauth)
    const res = fireCallback('/somewhere-else')
    expect(res.writeHead.mock.calls[0][0]).toBe(404)
    expect(res.end.mock.calls[0][0]).toBe('Not found')
  })

  it('fails the token exchange with a token-sign-in hint', async () => {
    const oauth = await freshOauth()
    const { requestId, state } = await beginGitLab(oauth)
    fireCallback(`/callback?code=CODE123&state=${state}`)
    m.apiFetch.mockResolvedValue({ ok: false, status: 400, json: { error: 'invalid_grant' }, text: '' })
    await expect(oauth.pollSignIn(requestId)).resolves.toMatchObject({
      status: 'failed',
      message: expect.stringContaining('sign in with a token instead')
    })
  })

  it('expires a browser challenge that took too long', async () => {
    const oauth = await freshOauth()
    const { requestId } = await beginGitLab(oauth)
    nowMs += 5 * 60_000 + 1
    await expect(oauth.pollSignIn(requestId)).resolves.toMatchObject({
      status: 'failed',
      message: 'The sign-in took too long and expired. Start it again.'
    })
  })

  it('exchanges a Gitea code, preferring JSON and falling back to form text', async () => {
    const oauth = await freshOauth()
    const challenge = await oauth.beginSignIn('gitea')
    const url = (challenge as { authorizeUrl: string }).authorizeUrl
    fireCallback(`/callback?code=GCODE&state=${stateOf(url)}`)
    m.apiFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: { accessToken: 'tok', expiresIn: 60, refreshToken: 'rt' },
      text: ''
    })
    await expect(oauth.pollSignIn(challenge.requestId)).resolves.toMatchObject({
      status: 'signed-in'
    })
    expect(m.giteaValidate).toHaveBeenCalledWith('https://gitea.com', 'tok', 'oauth')
    const body = (m.apiFetch.mock.calls[0][1] as { body: string }).body
    expect(body).toContain('code=GCODE')

    const second = await oauth.beginSignIn('gitea')
    const secondUrl = (second as { authorizeUrl: string }).authorizeUrl
    fireCallback(`/callback?code=GCODE2&state=${stateOf(secondUrl)}`)
    m.apiFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: {},
      text: 'access_token=tok2&expires_in=30&refresh_token=rt2'
    })
    await expect(oauth.pollSignIn(second.requestId)).resolves.toMatchObject({
      status: 'signed-in'
    })
    const secondCredential = m.addAccount.mock.calls[1][0].credential as {
      token: string
      refreshToken: string | null
    }
    expect(secondCredential.token).toBe('tok2')
    expect(secondCredential.refreshToken).toBe('rt2')
  })

  it('fails a Gitea token exchange with the token hint', async () => {
    const oauth = await freshOauth()
    const challenge = await oauth.beginSignIn('gitea')
    const url = (challenge as { authorizeUrl: string }).authorizeUrl
    fireCallback(`/callback?code=GCODE&state=${stateOf(url)}`)
    m.apiFetch.mockResolvedValue({ ok: false, status: 400, json: {}, text: '' })
    await expect(oauth.pollSignIn(challenge.requestId)).resolves.toMatchObject({
      status: 'failed',
      message: expect.stringContaining('sign in with a token instead')
    })
  })

  it('exchanges a Bitbucket code with basic auth', async () => {
    const oauth = await freshOauth()
    const challenge = await oauth.beginSignIn('bitbucket')
    const url = (challenge as { authorizeUrl: string }).authorizeUrl
    fireCallback(`/callback?code=BCODE&state=${stateOf(url)}`)
    m.apiFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: { access_token: 'tok', refresh_token: 'rt' },
      text: ''
    })
    await expect(oauth.pollSignIn(challenge.requestId)).resolves.toMatchObject({
      status: 'signed-in'
    })
    const [callUrl, init] = m.apiFetch.mock.calls[0]
    expect(callUrl).toBe('https://bitbucket.org/site/oauth2/access_token')
    const headers = (init as { headers: Record<string, string> }).headers
    expect(headers.Authorization).toBe(
      `Basic ${Buffer.from('bbcid:bbsec', 'utf8').toString('base64')}`
    )
    expect((init as { body: string }).body).toBe('grant_type=authorization_code&code=BCODE')
  })

  it('fails a Bitbucket token exchange with the app-password hint', async () => {
    const oauth = await freshOauth()
    const challenge = await oauth.beginSignIn('bitbucket')
    const url = (challenge as { authorizeUrl: string }).authorizeUrl
    fireCallback(`/callback?code=BCODE&state=${stateOf(url)}`)
    m.apiFetch.mockResolvedValue({ ok: false, status: 401, json: {}, text: '' })
    await expect(oauth.pollSignIn(challenge.requestId)).resolves.toMatchObject({
      status: 'failed',
      message: expect.stringContaining('app password instead')
    })
  })

  it('closes the callback server when the last challenge is cancelled', async () => {
    const oauth = await freshOauth()
    const challenge = await oauth.beginSignIn('gitlab')
    const server = m.servers[0]
    oauth.cancelSignIn(challenge.requestId)
    expect(server.close).toHaveBeenCalled()
    await expect(oauth.pollSignIn(challenge.requestId)).resolves.toMatchObject({
      status: 'failed',
      message: expect.stringContaining('no longer pending')
    })
  })

  it('cancelSignIn ignores unknown ids', async () => {
    const oauth = await freshOauth()
    expect(() => oauth.cancelSignIn('missing')).not.toThrow()
  })
})