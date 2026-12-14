import { mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, describe, expect, it, vi } from 'vitest'

const userData = mkdtempSync(join(tmpdir(), 'aspen-secret-'))

vi.mock('electron', () => ({
  app: {
    getPath: (name: string) =>
      name === 'userData' ? userData : join(userData, name.replace(/[^a-z]/gi, '')),
    getName: () => 'Aspen',
    getVersion: () => '0.0.0-test',
    quit: () => undefined,
    isPackaged: false
  },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: (s: string) => Buffer.from(s, 'utf8'),
    decryptString: (b: Buffer) => b.toString('utf8')
  }
}))

vi.mock('../src/main/providers/github', () => ({
  githubClient: { validate: vi.fn() },
  githubRepoHost: vi.fn(() => 'github.com'),
  githubSiteRoot: vi.fn(() => 'https://github.com')
}))
vi.mock('../src/main/providers/gitlab', () => ({
  gitlabClient: { validate: vi.fn() }
}))
vi.mock('../src/main/providers/refresh', () => ({
  githubRefreshToken: vi.fn(async () => null),
  gitlabRefreshToken: vi.fn(async () => null)
}))

import { addAccount, getAccountToken } from '../src/main/accounts'

const IDENTITY = { login: 'u', displayName: 'U', avatarUrl: null, email: null }

describe('account secret persistence', () => {
  afterAll(() => rmSync(userData, { recursive: true, force: true }))

  it('persists the minted clientId so refresh uses it, not the live setting', async () => {
    const account = await addAccount({
      provider: 'github',
      apiBase: 'https://github.com',
      authKind: 'oauth',
      identity: IDENTITY,
      credential: {
        token: 'tok',
        refreshToken: 'ref',
        expiresAt: Date.now() + 3_600_000,
        clientId: 'minted-client-id'
      }
    })
    const secretFile = join(userData, `account-token-${account.id}.bin`)
    const raw = JSON.parse(readFileSync(secretFile, 'utf8'))
    expect(raw.clientId).toBe('minted-client-id')
    // And the read path surfaces it.
    const token = await getAccountToken(account, { forceRefresh: true })
    expect(token).toBe('tok')
  })

  it('omits clientId when the credential has none (PAT sign-in)', async () => {
    const account = await addAccount({
      provider: 'github',
      apiBase: 'https://github.com',
      authKind: 'pat',
      identity: { ...IDENTITY, login: 'pat-user' },
      credential: { token: 'pat-tok', refreshToken: null, expiresAt: null }
    })
    const secretFile = join(userData, `account-token-${account.id}.bin`)
    const raw = JSON.parse(readFileSync(secretFile, 'utf8'))
    expect(raw.clientId).toBeUndefined()
    expect(raw.token).toBe('pat-tok')
  })
})