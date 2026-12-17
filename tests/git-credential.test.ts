import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AccountInfo, AccountProvider } from '../src/shared/models'

const secret = vi.hoisted(() => ({ token: 'tok-123' as string | null }))

vi.mock('electron', () => ({
  app: {
    getPath: () => '/tmp/aspen-git-credential-test'
  }
}))

vi.mock('../src/main/settings', () => ({
  getAccountsConfig: async () => ({}),
  readSecretFile: async () =>
    secret.token === null ? null : JSON.stringify({ token: secret.token }),
  writeSecretFile: async () => {}
}))

import { accountGitCredential } from '../src/main/accounts'

function account(provider: AccountProvider, login: string): AccountInfo {
  return {
    id: `acct-${provider}-${login}`,
    provider,
    apiBase:
      provider === 'bitbucket'
        ? 'https://api.bitbucket.org/2.0'
        : `https://${provider}.com`,
    login,
    displayName: login,
    avatarUrl: null,
    email: null,
    authKind: 'pat'
  }
}

describe('accountGitCredential', () => {
  beforeEach(() => {
    secret.token = 'tok-123'
  })

  it('uses oauth2 as the git user for gitlab', async () => {
    expect(await accountGitCredential(account('gitlab', 'dev'))).toEqual({
      user: 'oauth2',
      token: 'tok-123'
    })
  })

  it('uses x-token-auth as the git user for bitbucket', async () => {
    expect(await accountGitCredential(account('bitbucket', 'dev'))).toEqual({
      user: 'x-token-auth',
      token: 'tok-123'
    })
  })

  it('uses the account login as the git user for github and gitea', async () => {
    expect(await accountGitCredential(account('github', 'mockcomic'))).toEqual({
      user: 'mockcomic',
      token: 'tok-123'
    })
    expect(await accountGitCredential(account('gitea', 'octo'))).toEqual({
      user: 'octo',
      token: 'tok-123'
    })
  })

  it('returns null when no token is stored', async () => {
    secret.token = null
    expect(await accountGitCredential(account('github', 'mockcomic'))).toBeNull()
  })
})