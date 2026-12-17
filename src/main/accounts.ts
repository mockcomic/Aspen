import { randomUUID } from 'crypto'
import { existsSync } from 'fs'
import { mkdir, readFile, rm, writeFile } from 'fs/promises'
import { join } from 'path'
import { app } from 'electron'
import type {
  AccountAuthKind,
  AccountInfo,
  AccountProvider,
  AccountSyncReport
} from '../shared/models'
import { getAccountsConfig, readSecretFile, writeSecretFile } from './settings'
import { githubRepoHost, githubSiteRoot } from './providers/github'
import { clientFor } from './providers/clients'
import { ProviderHttpError } from './providers/http'
import {
  githubRefreshToken,
  gitlabRefreshToken,
  giteaRefreshToken,
  bitbucketRefreshToken
} from './providers/refresh'
import { AVATAR_MAX_BYTES } from './providers/config'
import type { ProviderIdentity } from './providers/types'
import {
  httpsHostOf,
  orderTokenCandidates,
  type GitTokenCredential,
  type TokenCandidate
} from './git/auth'
import { toWebRepository } from './git/github-url'

export interface AccountCredential {
  readonly token: string
  readonly refreshToken: string | null
  readonly expiresAt: number | null
  readonly clientId?: string | null
}

type StoredAccount = AccountInfo

let cached: StoredAccount[] | null = null

const avatarCache = new Map<string, string | null>()

function accountsPath(): string {
  return join(app.getPath('userData'), 'aspen-accounts.json')
}

function secretPath(id: string): string {
  return join(app.getPath('userData'), `account-token-${id}.bin`)
}

async function load(): Promise<StoredAccount[]> {
  if (cached !== null) return cached
  try {
    if (existsSync(accountsPath())) {
      const raw = await readFile(accountsPath(), 'utf8')
      const parsed: unknown = JSON.parse(raw)
      cached = Array.isArray(parsed) ? (parsed as StoredAccount[]) : []
      return cached
    }
  } catch (err) {
    console.error('Failed to read accounts, using empty list:', err)
  }
  cached = []
  return cached
}

async function persist(): Promise<void> {
  if (cached === null) return
  await mkdir(app.getPath('userData'), { recursive: true })
  await writeFile(accountsPath(), JSON.stringify(cached, null, 2), 'utf8')
}

export async function listAccounts(): Promise<AccountInfo[]> {
  return (await load()).map(a => ({ ...a }))
}

export async function getAccount(id: string): Promise<AccountInfo | null> {
  const found = (await load()).find(a => a.id === id)
  return found ? { ...found } : null
}

export async function addAccount(input: {
  provider: AccountProvider
  apiBase: string
  authKind: AccountAuthKind
  identity: ProviderIdentity
  credential: AccountCredential
}): Promise<AccountInfo> {
  const accounts = await load()
  const replaced = accounts.filter(
    a =>
      a.provider === input.provider &&
      a.apiBase === input.apiBase &&
      a.login === input.identity.login
  )
  const account: StoredAccount = {
    id: randomUUID(),
    provider: input.provider,
    apiBase: input.apiBase,
    login: input.identity.login,
    displayName: input.identity.displayName,
    avatarUrl: input.identity.avatarUrl,
    email: input.identity.email,
    authKind: input.authKind
  }
  await writeSecret(account.id, input.credential)
  for (const old of replaced) {
    await rm(secretPath(old.id), { force: true }).catch(() => undefined)
  }
  cached = [...accounts.filter(a => !replaced.includes(a)), account]
  await persist()
  avatarCache.delete(account.id)
  for (const old of replaced) avatarCache.delete(old.id)
  return { ...account }
}

export async function removeAccount(id: string): Promise<void> {
  const accounts = await load()
  const found = accounts.find(a => a.id === id)
  if (found === undefined) return
  cached = accounts.filter(a => a.id !== id)
  await persist()
  await rm(secretPath(id), { force: true }).catch(() => undefined)
  avatarCache.delete(id)
}

async function readSecret(id: string): Promise<AccountCredential | null> {
  try {
    const raw = await readSecretFile(secretPath(id))
    if (raw === null) return null
    const parsed: unknown = JSON.parse(raw)
    if (parsed === null || typeof parsed !== 'object') return null
    const json = parsed as Record<string, unknown>
    const token = typeof json.token === 'string' ? json.token : null
    if (token === null || token.length === 0) return null
    return {
      token,
      refreshToken:
        typeof json.refreshToken === 'string' && json.refreshToken.length > 0
          ? json.refreshToken
          : null,
      expiresAt:
        typeof json.expiresAt === 'number' && json.expiresAt > 0
          ? json.expiresAt
          : null,
      clientId: typeof json.clientId === 'string' && json.clientId.length > 0
        ? json.clientId
        : null
    }
  } catch {
    return null
  }
}

async function writeSecret(id: string, credential: AccountCredential): Promise<void> {
  await writeSecretFile(
    secretPath(id),
    JSON.stringify({
      token: credential.token,
      ...(credential.refreshToken !== null ? { refreshToken: credential.refreshToken } : {}),
      ...(credential.expiresAt !== null ? { expiresAt: credential.expiresAt } : {})
    })
  )
}

export async function getAccountToken(
  account: AccountInfo,
  opts?: { forceRefresh?: boolean }
): Promise<string | null> {
  const secret = await readSecret(account.id)
  if (secret === null) return null
  const expiringSoon =
    secret.expiresAt !== null && secret.expiresAt - Date.now() < 60_000
  const refreshable =
    account.authKind === 'oauth' &&
    secret.refreshToken !== null &&
    (expiringSoon || opts?.forceRefresh === true)
  if (refreshable) {
    const {
      gitlabClientId,
      githubClientId,
      giteaClientId,
      bitbucketClientId,
      bitbucketClientSecret
    } = await getAccountsConfig()
    const mintedId = typeof secret.clientId === 'string' && secret.clientId.length > 0 ? secret.clientId : null
    const refreshed =
      account.provider === 'gitlab'
        ? await gitlabRefreshToken(account.apiBase, mintedId ?? gitlabClientId, secret)
        : account.provider === 'gitea'
          ? await giteaRefreshToken(account.apiBase, mintedId ?? giteaClientId, secret)
          : account.provider === 'bitbucket'
            ? await bitbucketRefreshToken(bitbucketClientId, bitbucketClientSecret, secret)
            : await githubRefreshToken(githubSiteRoot(account.apiBase), mintedId ?? githubClientId, secret)
    if (refreshed !== null) {
      await writeSecret(account.id, refreshed)
      return refreshed.token
    }
  }
  return secret.token
}

export async function syncAccountIdentities(): Promise<AccountSyncReport> {
  const accounts = await load()
  const signedOut: Array<{ login: string; provider: AccountProvider }> = []
  const patches = new Map<string, Partial<AccountInfo>>()
  let changed = false
  for (const account of accounts) {
    const token = await getAccountToken(account)
    if (token === null) continue
    try {
      const identity = await clientFor(account.provider).validate(
        account.apiBase,
        token,
        account.authKind
      )
      if (
        identity.displayName !== account.displayName ||
        identity.avatarUrl !== account.avatarUrl ||
        identity.email !== account.email
      ) {
        patches.set(account.id, {
          displayName: identity.displayName,
          avatarUrl: identity.avatarUrl,
          email: identity.email
        })
        avatarCache.delete(account.id)
        changed = true
      }
    } catch (err) {
      if (err instanceof ProviderHttpError && (err.status === 401 || err.status === 403)) {
        signedOut.push({ login: account.login, provider: account.provider })
        await removeAccount(account.id)
        changed = true
      }
    }
  }
  if (changed && cached !== null) {
    cached = cached.map(a => ({ ...a, ...(patches.get(a.id) ?? {}) }))
    await persist()
  }
  return { accounts: (await load()).map(a => ({ ...a })), signedOut }
}

export async function accountAvatar(account: AccountInfo): Promise<string | null> {
  const hit = avatarCache.get(account.id)
  if (hit !== undefined) return hit
  let dataUrl: string | null = null
  if (account.avatarUrl !== null) {
    try {
      const res = await fetch(account.avatarUrl, {
        signal: AbortSignal.timeout(10_000),
        redirect: 'follow'
      })
      const mime = res.headers.get('content-type')?.split(';')[0]?.toLowerCase() ?? ''
      if (res.ok && mime.startsWith('image/')) {
        const buf = Buffer.from(await res.arrayBuffer())
        if (buf.length > 0 && buf.length <= AVATAR_MAX_BYTES) {
          dataUrl = `data:${mime};base64,${buf.toString('base64')}`
        }
      }
    } catch {
    }
  }
  avatarCache.set(account.id, dataUrl)
  return dataUrl
}

export function accountRepoHost(account: AccountInfo): string {
  if (account.provider === 'bitbucket') return 'bitbucket.org'
  return account.provider === 'github'
    ? githubRepoHost(account.apiBase)
    : new URL(account.apiBase).hostname.toLowerCase()
}

export async function accountCoversHost(remoteHost: string): Promise<boolean> {
  const wanted = remoteHost.toLowerCase()
  return (await load()).some(
    a => a.provider !== 'gitlab' && accountRepoHost(a) === wanted
  )
}

// The signed-in account whose host covers a git remote — any provider, so the
// pull-request desk and the "view on …" labels can tell a LAN Gitea instance
// apart from github.com by host alone.
export async function coveringAccountForRemote(
  remoteUrl: string | null
): Promise<AccountInfo | null> {
  if (remoteUrl === null) return null
  const web = toWebRepository(remoteUrl)
  if (web === null) return null
  const wanted = web.host.toLowerCase()
  return (await load()).find(a => accountRepoHost(a) === wanted) ?? null
}

export async function accountGitCredential(
  account: AccountInfo
): Promise<{ user: string; token: string } | null> {
  const token = await getAccountToken(account)
  if (token === null) return null
  return {
    user:
      account.provider === 'gitlab'
        ? 'oauth2'
        : account.provider === 'bitbucket'
          ? 'x-token-auth'
          : account.login,
    token
  }
}

export async function gitTokenCredentials(
  remoteUrl: string | null
): Promise<GitTokenCredential[]> {
  if (remoteUrl === null) return []
  const host = httpsHostOf(remoteUrl)
  if (host === null) return []
  const candidates: TokenCandidate[] = []
  for (const account of await load()) {
    if (accountRepoHost(account) !== host) continue
    const credential = await accountGitCredential(account)
    if (credential === null) continue
    candidates.push({ login: account.login, credential })
  }
  return orderTokenCandidates(remoteUrl, candidates)
}
