import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'

const holder = vi.hoisted(() => ({ dir: '' }))
const refreshMocks = vi.hoisted(() => ({
  github: vi.fn(),
  gitlab: vi.fn(),
  gitea: vi.fn(),
  bitbucket: vi.fn()
}))
const clientFor = vi.hoisted(() => vi.fn())

vi.mock('electron', () => ({
  app: {
    getPath: () => holder.dir,
    on: vi.fn(),
    getName: () => 'Aspen',
    getVersion: () => '0.0.0-test'
  },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: (s: string) => Buffer.from(s, 'utf8'),
    decryptString: (b: Buffer) => b.toString('utf8')
  },
  dialog: { showOpenDialog: vi.fn() },
  shell: { openExternal: vi.fn() },
  clipboard: { writeText: vi.fn() },
  ipcMain: { handle: vi.fn() }
}))

vi.mock('../src/main/providers/refresh', () => ({
  githubRefreshToken: refreshMocks.github,
  gitlabRefreshToken: refreshMocks.gitlab,
  giteaRefreshToken: refreshMocks.gitea,
  bitbucketRefreshToken: refreshMocks.bitbucket
}))

vi.mock('../src/main/providers/clients', () => ({
  clientFor
}))

type AccountsModule = typeof import('../src/main/accounts')
type SettingsModule = typeof import('../src/main/settings')

const roots: string[] = []

async function freshModules(): Promise<{ accounts: AccountsModule; settings: SettingsModule }> {
  const dir = mkdtempSync(join(tmpdir(), 'aspen-accounts-'))
  roots.push(dir)
  holder.dir = dir
  vi.resetModules()
  const accounts = await import('../src/main/accounts')
  const settings = await import('../src/main/settings')
  return { accounts, settings }
}

function secretFile(dir: string, id: string): string {
  return join(dir, `account-token-${id}.bin`)
}

function accountsFile(dir: string): string {
  return join(dir, 'aspen-accounts.json')
}

function githubAccountInput(login = 'octo') {
  return {
    provider: 'github' as const,
    apiBase: 'https://api.github.com',
    authKind: 'pat' as const,
    identity: { login, displayName: `Name ${login}`, avatarUrl: null, email: `${login}@example.com` },
    credential: { token: `tok-${login}`, refreshToken: null, expiresAt: null }
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  refreshMocks.github.mockReset()
  refreshMocks.gitlab.mockReset()
  refreshMocks.gitea.mockReset()
  refreshMocks.bitbucket.mockReset()
  clientFor.mockReset()
})

afterAll(() => {
  for (const dir of roots) rmSync(dir, { recursive: true, force: true })
})

describe('account records', () => {
  it('adds an account, persists it and writes its secret', async () => {
    const { accounts } = await freshModules()
    const added = await accounts.addAccount(githubAccountInput())
    expect(added.id).toMatch(/[0-9a-f-]{36}/)
    expect(added.login).toBe('octo')
    expect(added.displayName).toBe('Name octo')
    const listed = await accounts.listAccounts()
    expect(listed).toHaveLength(1)
    expect(listed[0].id).toBe(added.id)
    const secret = JSON.parse(readFileSync(secretFile(holder.dir, added.id), 'utf8')) as { token: string }
    expect(secret.token).toBe('tok-octo')
    const stored = JSON.parse(readFileSync(accountsFile(holder.dir), 'utf8')) as Array<{ id: string }>
    expect(stored.map(a => a.id)).toEqual([added.id])
  })

  it('hands out copies that do not mutate the store', async () => {
    const { accounts } = await freshModules()
    const added = await accounts.addAccount(githubAccountInput())
    const one = await accounts.getAccount(added.id)
    expect(one).not.toBeNull()
    ;(one as { displayName: string }).displayName = 'mutated'
    const list = await accounts.listAccounts()
    expect(list[0].displayName).toBe('Name octo')
    expect((await accounts.getAccount(added.id))?.displayName).toBe('Name octo')
    expect(await accounts.getAccount('unknown')).toBeNull()
  })

  it('replaces an account with the same provider, api base and login', async () => {
    const { accounts } = await freshModules()
    const first = await accounts.addAccount(githubAccountInput())
    const second = await accounts.addAccount(githubAccountInput())
    const listed = await accounts.listAccounts()
    expect(listed).toHaveLength(1)
    expect(listed[0].id).toBe(second.id)
    expect(() => readFileSync(secretFile(holder.dir, first.id))).toThrow()
  })

  it('keeps accounts that differ by login', async () => {
    const { accounts } = await freshModules()
    await accounts.addAccount(githubAccountInput('octo'))
    await accounts.addAccount(githubAccountInput('hubot'))
    expect(await accounts.listAccounts()).toHaveLength(2)
  })

  it('removes an account and its secret, ignoring unknown ids', async () => {
    const { accounts } = await freshModules()
    const added = await accounts.addAccount(githubAccountInput())
    await accounts.removeAccount('unknown')
    expect(await accounts.listAccounts()).toHaveLength(1)
    await accounts.removeAccount(added.id)
    expect(await accounts.listAccounts()).toEqual([])
    expect(() => readFileSync(secretFile(holder.dir, added.id))).toThrow()
  })
})

describe('getAccountToken', () => {
  it('returns null when the secret is missing', async () => {
    const { accounts } = await freshModules()
    const added = await accounts.addAccount(githubAccountInput())
    rmSync(secretFile(holder.dir, added.id), { force: true })
    expect(await accounts.getAccountToken(added)).toBeNull()
  })

  it('never refreshes a pat even when forced', async () => {
    const { accounts } = await freshModules()
    const added = await accounts.addAccount({
      ...githubAccountInput(),
      credential: { token: 't0', refreshToken: 'r0', expiresAt: Date.now() - 1000 }
    })
    const token = await accounts.getAccountToken(added, { forceRefresh: true })
    expect(token).toBe('t0')
    expect(refreshMocks.github).not.toHaveBeenCalled()
  })

  it('refreshes an oauth token that is expiring soon', async () => {
    const { accounts } = await freshModules()
    const expiresAt = Date.now() + 30_000
    const added = await accounts.addAccount({
      ...githubAccountInput(),
      authKind: 'oauth',
      credential: { token: 't0', refreshToken: 'r0', expiresAt }
    })
    refreshMocks.github.mockResolvedValue({
      token: 't1',
      refreshToken: 'r1',
      expiresAt: Date.now() + 3_600_000
    })
    const token = await accounts.getAccountToken(added)
    expect(token).toBe('t1')
    expect(refreshMocks.github).toHaveBeenCalledWith(
      'https://github.com',
      '178c6fc778ccc68e1d6a',
      expect.objectContaining({ token: 't0', refreshToken: 'r0', expiresAt })
    )
    const secret = JSON.parse(readFileSync(secretFile(holder.dir, added.id), 'utf8')) as { token: string }
    expect(secret.token).toBe('t1')
  })

  it('keeps the old token when the refresh fails', async () => {
    const { accounts } = await freshModules()
    const added = await accounts.addAccount({
      ...githubAccountInput(),
      authKind: 'oauth',
      credential: { token: 't0', refreshToken: 'r0', expiresAt: Date.now() + 1000 }
    })
    refreshMocks.github.mockResolvedValue(null)
    expect(await accounts.getAccountToken(added, { forceRefresh: true })).toBe('t0')
  })

  it('prefers a client id minted into the secret over the stored config', async () => {
    const { accounts } = await freshModules()
    const added = await accounts.addAccount({
      ...githubAccountInput(),
      authKind: 'oauth',
      credential: { token: 't0', refreshToken: 'r0', expiresAt: Date.now() + 1000 }
    })
    writeFileSync(
      secretFile(holder.dir, added.id),
      JSON.stringify({ token: 't0', refreshToken: 'r0', expiresAt: Date.now() + 1000, clientId: 'minted-id' }),
      'utf8'
    )
    refreshMocks.github.mockResolvedValue(null)
    await accounts.getAccountToken(added, { forceRefresh: true })
    expect(refreshMocks.github).toHaveBeenCalledWith(
      'https://github.com',
      'minted-id',
      expect.objectContaining({ clientId: 'minted-id' })
    )
  })

  it('dispatches the refresh to the right provider', async () => {
    const { accounts } = await freshModules()
    const gitlab = await accounts.addAccount({
      provider: 'gitlab',
      apiBase: 'https://gitlab.com',
      authKind: 'oauth',
      identity: { login: 'gl', displayName: 'GL', avatarUrl: null, email: null },
      credential: { token: 'g0', refreshToken: 'gr', expiresAt: Date.now() + 1000 }
    })
    refreshMocks.gitlab.mockResolvedValue(null)
    await accounts.getAccountToken(gitlab, { forceRefresh: true })
    expect(refreshMocks.gitlab).toHaveBeenCalledWith('https://gitlab.com', '', expect.objectContaining({ token: 'g0' }))

    const gitea = await accounts.addAccount({
      provider: 'gitea',
      apiBase: 'https://gitea.example.com',
      authKind: 'oauth',
      identity: { login: 'ga', displayName: 'GA', avatarUrl: null, email: null },
      credential: { token: 'qa0', refreshToken: 'qr', expiresAt: Date.now() + 1000 }
    })
    refreshMocks.gitea.mockResolvedValue(null)
    await accounts.getAccountToken(gitea, { forceRefresh: true })
    expect(refreshMocks.gitea).toHaveBeenCalledWith('https://gitea.example.com', '', expect.objectContaining({ token: 'qa0' }))

    const bb = await accounts.addAccount({
      provider: 'bitbucket',
      apiBase: 'https://api.bitbucket.org/2.0',
      authKind: 'oauth',
      identity: { login: 'bb', displayName: 'BB', avatarUrl: null, email: null },
      credential: { token: 'b0', refreshToken: 'br', expiresAt: Date.now() + 1000 }
    })
    refreshMocks.bitbucket.mockResolvedValue(null)
    await accounts.getAccountToken(bb, { forceRefresh: true })
    expect(refreshMocks.bitbucket).toHaveBeenCalledWith('', '', expect.objectContaining({ token: 'b0' }))
  })
})

describe('syncAccountIdentities', () => {
  it('patches display fields that drifted from the provider', async () => {
    const { accounts } = await freshModules()
    await accounts.addAccount(githubAccountInput())
    const validate = vi.fn(async () => ({
      login: 'octo',
      displayName: 'New Name',
      avatarUrl: 'https://avatars/2.png',
      email: 'new@example.com'
    }))
    clientFor.mockReturnValue({ validate })
    const report = await accounts.syncAccountIdentities()
    expect(report.signedOut).toEqual([])
    expect(report.accounts[0].displayName).toBe('New Name')
    expect(report.accounts[0].email).toBe('new@example.com')
    const stored = JSON.parse(readFileSync(accountsFile(holder.dir), 'utf8')) as Array<{ displayName: string }>
    expect(stored[0].displayName).toBe('New Name')
  })

  it('signs out an account whose token comes back 401', async () => {
    const { accounts } = await freshModules()
    const added = await accounts.addAccount(githubAccountInput())
    const { ProviderHttpError } = await import('../src/main/providers/http')
    const validate = vi.fn(async () => {
      throw new ProviderHttpError(401, 'bad token')
    })
    clientFor.mockReturnValue({ validate })
    const report = await accounts.syncAccountIdentities()
    expect(report.signedOut).toEqual([{ login: 'octo', provider: 'github' }])
    expect(report.accounts).toEqual([])
    expect(await accounts.listAccounts()).toHaveLength(0)
    expect(() => readFileSync(secretFile(holder.dir, added.id))).toThrow()
  })

  it('ignores other errors and keeps the account', async () => {
    const { accounts } = await freshModules()
    await accounts.addAccount(githubAccountInput())
    const { ProviderHttpError } = await import('../src/main/providers/http')
    const validate = vi.fn(async () => {
      throw new ProviderHttpError(500, 'boom')
    })
    clientFor.mockReturnValue({ validate })
    const report = await accounts.syncAccountIdentities()
    expect(report.signedOut).toEqual([])
    expect(report.accounts).toHaveLength(1)
  })

  it('skips accounts without a usable token', async () => {
    const { accounts } = await freshModules()
    const added = await accounts.addAccount(githubAccountInput())
    rmSync(secretFile(holder.dir, added.id), { force: true })
    const validate = vi.fn()
    clientFor.mockReturnValue({ validate })
    const report = await accounts.syncAccountIdentities()
    expect(validate).not.toHaveBeenCalled()
    expect(report.accounts).toHaveLength(1)
  })
})

describe('avatars', () => {
  function fetchStub(res: { ok: boolean; contentType: string; bytes: Uint8Array }) {
    const fn = vi.fn(async () => ({
      ok: res.ok,
      headers: new Headers({ 'content-type': res.contentType }),
      arrayBuffer: async () => res.bytes.buffer.slice(res.bytes.byteOffset, res.bytes.byteOffset + res.bytes.byteLength)
    }))
    vi.stubGlobal('fetch', fn)
    return fn
  }

  it('builds a data url for a small image and caches it', async () => {
    const { accounts } = await freshModules()
    const added = await accounts.addAccount({
      ...githubAccountInput(),
      identity: { login: 'octo', displayName: 'O', avatarUrl: 'https://avatars/1.png', email: null }
    })
    const bytes = new Uint8Array([1, 2, 3, 4])
    const fn = fetchStub({ ok: true, contentType: 'image/png; charset=binary', bytes })
    const url = await accounts.accountAvatar(added)
    expect(url).toBe(`data:image/png;base64,${Buffer.from(bytes).toString('base64')}`)
    await accounts.accountAvatar(added)
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('rejects non-images, failures, oversize bodies and blank urls', async () => {
    const { accounts } = await freshModules()
    const base = githubAccountInput()
    const withAvatar = await accounts.addAccount({
      ...base,
      identity: { login: 'octo', displayName: 'O', avatarUrl: 'https://avatars/1.png', email: null }
    })
    fetchStub({ ok: true, contentType: 'text/html', bytes: new Uint8Array([1]) })
    expect(await accounts.accountAvatar(withAvatar)).toBeNull()

    const other = await accounts.addAccount(githubAccountInput('hubot'))
    const withAvatar2 = await accounts.addAccount({
      ...githubAccountInput('mesut'),
      identity: { login: 'mesut', displayName: 'M', avatarUrl: 'https://avatars/2.png', email: null }
    })
    fetchStub({ ok: false, contentType: 'image/png', bytes: new Uint8Array([1]) })
    expect(await accounts.accountAvatar(withAvatar2)).toBeNull()

    const big = new Uint8Array(256 * 1024 + 1)
    fetchStub({ ok: true, contentType: 'image/png', bytes: big })
    expect(await accounts.accountAvatar(withAvatar2)).toBeNull()

    const noAvatar = await accounts.addAccount(githubAccountInput('none'))
    const fn = fetchStub({ ok: true, contentType: 'image/png', bytes: new Uint8Array([1]) })
    expect(await accounts.accountAvatar(noAvatar)).toBeNull()
    expect(fn).not.toHaveBeenCalled()
    expect(other.login).toBe('hubot')
  })

  it('swallows fetch failures', async () => {
    const { accounts } = await freshModules()
    const added = await accounts.addAccount({
      ...githubAccountInput(),
      identity: { login: 'octo', displayName: 'O', avatarUrl: 'https://avatars/1.png', email: null }
    })
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new Error('offline')
    }))
    expect(await accounts.accountAvatar(added)).toBeNull()
  })
})

describe('host mapping', () => {
  it('maps account providers to repo hosts', async () => {
    const { accounts } = await freshModules()
    const gh = await accounts.addAccount(githubAccountInput())
    expect(accounts.accountRepoHost(gh)).toBe('github.com')
    const ghEnterprise = await accounts.addAccount({
      ...githubAccountInput('ent'),
      apiBase: 'https://git.acme.com/api/v3'
    })
    expect(accounts.accountRepoHost(ghEnterprise)).toBe('git.acme.com')
    const bb = await accounts.addAccount({
      provider: 'bitbucket',
      apiBase: 'https://api.bitbucket.org/2.0',
      authKind: 'pat',
      identity: { login: 'bb', displayName: 'BB', avatarUrl: null, email: null },
      credential: { token: 'b', refreshToken: null, expiresAt: null }
    })
    expect(accounts.accountRepoHost(bb)).toBe('bitbucket.org')
    const gl = await accounts.addAccount({
      provider: 'gitlab',
      apiBase: 'https://gitlab.example.com',
      authKind: 'pat',
      identity: { login: 'gl', displayName: 'GL', avatarUrl: null, email: null },
      credential: { token: 'g', refreshToken: null, expiresAt: null }
    })
    expect(accounts.accountRepoHost(gl)).toBe('gitlab.example.com')
  })

  it('covers hosts but never gitlab', async () => {
    const { accounts } = await freshModules()
    await accounts.addAccount(githubAccountInput())
    await accounts.addAccount({
      provider: 'gitlab',
      apiBase: 'https://gitlab.com',
      authKind: 'pat',
      identity: { login: 'gl', displayName: 'GL', avatarUrl: null, email: null },
      credential: { token: 'g', refreshToken: null, expiresAt: null }
    })
    expect(await accounts.accountCoversHost('github.com')).toBe(true)
    expect(await accounts.accountCoversHost('GITHUB.COM')).toBe(true)
    expect(await accounts.accountCoversHost('gitlab.com')).toBe(false)
    expect(await accounts.accountCoversHost('example.com')).toBe(false)
  })

  it('finds the covering account for a remote url', async () => {
    const { accounts } = await freshModules()
    await accounts.addAccount(githubAccountInput())
    expect((await accounts.coveringAccountForRemote('git@github.com:octo/repo.git'))?.login).toBe('octo')
    expect((await accounts.coveringAccountForRemote('https://github.com/octo/repo.git'))?.login).toBe('octo')
    expect(await accounts.coveringAccountForRemote(null)).toBeNull()
    expect(await accounts.coveringAccountForRemote('not a url')).toBeNull()
    expect(await accounts.coveringAccountForRemote('https://gitlab.com/o/r.git')).toBeNull()
  })
})

describe('git credentials', () => {
  it('uses the provider-specific git user names', async () => {
    const { accounts } = await freshModules()
    const gh = await accounts.addAccount(githubAccountInput())
    expect(await accounts.accountGitCredential(gh)).toEqual({ user: 'octo', token: 'tok-octo' })
    const gl = await accounts.addAccount({
      provider: 'gitlab',
      apiBase: 'https://gitlab.com',
      authKind: 'pat',
      identity: { login: 'gl', displayName: 'GL', avatarUrl: null, email: null },
      credential: { token: 'gt', refreshToken: null, expiresAt: null }
    })
    expect(await accounts.accountGitCredential(gl)).toEqual({ user: 'oauth2', token: 'gt' })
    const bb = await accounts.addAccount({
      provider: 'bitbucket',
      apiBase: 'https://api.bitbucket.org/2.0',
      authKind: 'pat',
      identity: { login: 'bb', displayName: 'BB', avatarUrl: null, email: null },
      credential: { token: 'bt', refreshToken: null, expiresAt: null }
    })
    expect(await accounts.accountGitCredential(bb)).toEqual({ user: 'x-token-auth', token: 'bt' })
    const noSecret = await accounts.addAccount(githubAccountInput('nosecret'))
    rmSync(secretFile(holder.dir, noSecret.id), { force: true })
    expect(await accounts.accountGitCredential(noSecret)).toBeNull()
  })

  it('ranks token candidates so the url owner comes first', async () => {
    const { accounts } = await freshModules()
    await accounts.addAccount(githubAccountInput('other'))
    const octo = await accounts.addAccount(githubAccountInput('octo'))
    const creds = await accounts.gitTokenCredentials('https://github.com/octo/repo.git')
    expect(creds).toHaveLength(2)
    expect(creds[0].user).toBe('octo')
    expect(creds[1].user).toBe('other')
    expect(octo.login).toBe('octo')
  })

  it('returns nothing for non-http remotes and unknown hosts', async () => {
    const { accounts } = await freshModules()
    await accounts.addAccount(githubAccountInput())
    expect(await accounts.gitTokenCredentials(null)).toEqual([])
    expect(await accounts.gitTokenCredentials('git@github.com:octo/repo.git')).toEqual([])
    expect(await accounts.gitTokenCredentials('https://gitlab.com/o/r.git')).toEqual([])
  })
})