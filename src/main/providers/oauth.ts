import { randomUUID } from 'crypto'
import { createServer, type Server } from 'http'
import type {
  AccountProvider,
  SignInChallenge,
  SignInStatus
} from '../../shared/models'
import { addAccount, type AccountCredential } from '../accounts'
import { getAccountsConfig } from '../settings'
import {
  githubClient,
  githubSiteRoot,
  normalizeGitHubApiBase
} from './github'
import { gitlabClient } from './gitlab'
import { giteaClient } from './gitea'
import { bitbucketClient, BITBUCKET_API_BASE } from './bitbucket'
import { apiFetch, providerErrorMessage, str, type ApiResponse } from './http'
import { OAUTH_REDIRECT_PORT, OAUTH_REDIRECT_URI } from './config'
import {
  bitbucketAuthorizeUrl,
  giteaAuthorizeUrl,
  gitlabAuthorizeUrl,
  parseCallbackParams,
  pkceMaterial
} from './oauth-urls'
import { deviceStartFailureMessage } from '../../shared/oauth-setup'

interface PendingSignIn {
  readonly requestId: string
  readonly provider: AccountProvider
  readonly apiBase: string
  readonly clientId: string
  readonly kind: SignInChallenge['kind']
  readonly expiresAt: number
  deviceCode?: string
  intervalMs: number
  nextPollAt: number
  verifier?: string
  state?: string
  code?: string
  denied?: string
  clientSecret?: string
}

const pending = new Map<string, PendingSignIn>()

const byState = new Map<string, PendingSignIn>()

let callbackServer: Server | null = null
let callbackStarting: Promise<void> | null = null

function sweepExpired(): void {
  const now = Date.now()
  for (const entry of [...pending.values()]) {
    if (entry.expiresAt <= now) closeEntry(entry)
  }
}

function closeEntry(entry: PendingSignIn): void {
  pending.delete(entry.requestId)
  if (entry.state !== undefined) byState.delete(entry.state)
  pruneCallbackServer()
}

function closeProviderPending(provider: AccountProvider): void {
  for (const entry of [...pending.values()]) {
    if (entry.provider === provider) closeEntry(entry)
  }
}

function webChallengesLive(): boolean {
  for (const entry of pending.values()) {
    if (entry.state !== undefined) return true
  }
  return false
}

function pruneCallbackServer(): void {
  if (callbackServer !== null && !webChallengesLive() && callbackStarting === null) {
    callbackServer.closeAllConnections?.()
    callbackServer.close()
    callbackServer = null
  }
}

function callbackPage(title: string, message: string): string {
  return `<!doctype html><meta charset="utf-8"><title>Aspen — ${title}</title>` +
    `<body style="font:14px -apple-system,'Segoe UI',sans-serif;padding:40px;">` +
    `<h2>${title}</h2><p>${message}</p>`
}

function providerName(provider: AccountProvider): string {
  switch (provider) {
    case 'github':
      return 'GitHub'
    case 'gitlab':
      return 'GitLab'
    case 'gitea':
      return 'Gitea'
    case 'bitbucket':
      return 'Bitbucket'
  }
}

function ensureCallbackServer(): Promise<void> {
  if (callbackServer !== null && callbackServer.listening) return Promise.resolve()
  if (callbackStarting !== null) return callbackStarting
  callbackStarting = new Promise<void>((resolve, reject) => {
    const server = createServer((req, res) => {
      const params = parseCallbackParams(req.url ?? '/')
      if (!new URL(req.url ?? '/', 'http://127.0.0.1').pathname.endsWith('/callback')) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('Not found')
        return
      }
      const entry = params.state === null ? undefined : byState.get(params.state)
      if (params.error !== null) {
        const message = params.errorDescription ?? params.error
        if (entry !== undefined) entry.denied = message
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(callbackPage('Sign-in failed', `Aspen was denied access (${message}). Close this tab and try again.`))
        return
      }
      if (entry === undefined || params.code === null) {
        if (entry !== undefined) entry.denied = 'The sign-in callback did not match this request.'
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(callbackPage('Sign-in failed', 'The callback did not match Aspen. Close this tab and try again.'))
        return
      }
      entry.code = params.code
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(callbackPage('Signed in', `Aspen received your ${providerName(entry.provider)} authorization. You can close this tab and return to Aspen.`))
    })
    server.once('error', err => {
      callbackStarting = null
      reject(
        new Error(
          `Could not listen on 127.0.0.1:${OAUTH_REDIRECT_PORT} for the browser sign-in redirect (${err.message}). ` +
          `Close whatever holds the port and retry, sign in with a token, or use GitHub's one-time code sign-in.`
        )
      )
    })
    server.listen(OAUTH_REDIRECT_PORT, '127.0.0.1', () => {
      callbackServer = server
      callbackStarting = null
      resolve()
    })
  })
  return callbackStarting
}

async function formPost(url: string, fields: Record<string, string>): Promise<ApiResponse> {
  return apiFetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json'
    },
    body: new URLSearchParams(fields).toString()
  })
}

async function beginGitHubDevice(
  apiBase: string,
  clientId: string
): Promise<SignInChallenge> {
  const root = githubSiteRoot(apiBase)
  const res = await formPost(`${root}/login/device/code`, {
    client_id: clientId,
    scope: 'repo'
  })
  if (!res.ok) {
    throw new Error(deviceStartFailureMessage(root, res.status))
  }
  const deviceCode = str(res.json.device_code)
  const userCode = str(res.json.user_code)
  const verificationUrl = str(res.json.verification_uri)
  if (deviceCode === null || userCode === null || verificationUrl === null) {
    throw new Error('GitHub returned an unreadable device-code response.')
  }
  const intervalSec =
    typeof res.json.interval === 'number' && res.json.interval >= 1
      ? res.json.interval
      : 5
  const expiresSec =
    typeof res.json.expires_in === 'number' && res.json.expires_in > 0
      ? res.json.expires_in
      : 900
  const entry: PendingSignIn = {
    requestId: randomUUID(),
    provider: 'github',
    apiBase,
    clientId,
    kind: 'github-device',
    expiresAt: Date.now() + expiresSec * 1000,
    deviceCode,
    intervalMs: intervalSec * 1000,
    nextPollAt: Date.now() + intervalSec * 1000
  }
  closeProviderPending('github')
  pending.set(entry.requestId, entry)
  return {
    kind: 'github-device',
    requestId: entry.requestId,
    userCode,
    verificationUrl,
    expiresAt: entry.expiresAt,
    intervalMs: entry.intervalMs
  }
}

async function beginGitLabBrowser(
  apiBase: string,
  clientId: string
): Promise<SignInChallenge> {
  const { verifier, challenge, state } = pkceMaterial()
  const entry: PendingSignIn = {
    requestId: randomUUID(),
    provider: 'gitlab',
    apiBase,
    clientId,
    kind: 'gitlab-browser',
    expiresAt: Date.now() + 5 * 60_000,
    intervalMs: 1000,
    nextPollAt: Date.now(),
    verifier,
    state
  }
  closeProviderPending('gitlab')
  await ensureCallbackServer()
  pending.set(entry.requestId, entry)
  byState.set(state, entry)
  return {
    kind: 'gitlab-browser',
    requestId: entry.requestId,
    authorizeUrl: gitlabAuthorizeUrl(apiBase, clientId, OAUTH_REDIRECT_URI, state, challenge)
  }
}

async function beginGiteaBrowser(
  apiBase: string,
  clientId: string
): Promise<SignInChallenge> {
  const { verifier, challenge, state } = pkceMaterial()
  const entry: PendingSignIn = {
    requestId: randomUUID(),
    provider: 'gitea',
    apiBase,
    clientId,
    kind: 'gitea-browser',
    expiresAt: Date.now() + 5 * 60_000,
    intervalMs: 1000,
    nextPollAt: Date.now(),
    verifier,
    state
  }
  closeProviderPending('gitea')
  await ensureCallbackServer()
  pending.set(entry.requestId, entry)
  byState.set(state, entry)
  return {
    kind: 'gitea-browser',
    requestId: entry.requestId,
    authorizeUrl: giteaAuthorizeUrl(apiBase, clientId, OAUTH_REDIRECT_URI, state, challenge)
  }
}

async function beginBitbucketBrowser(
  apiBase: string,
  clientId: string,
  clientSecret: string
): Promise<SignInChallenge> {
  const { state } = pkceMaterial()
  const entry: PendingSignIn = {
    requestId: randomUUID(),
    provider: 'bitbucket',
    apiBase,
    clientId,
    kind: 'bitbucket-browser',
    expiresAt: Date.now() + 5 * 60_000,
    intervalMs: 1000,
    nextPollAt: Date.now(),
    state,
    clientSecret
  }
  closeProviderPending('bitbucket')
  await ensureCallbackServer()
  pending.set(entry.requestId, entry)
  byState.set(state, entry)
  return {
    kind: 'bitbucket-browser',
    requestId: entry.requestId,
    authorizeUrl: bitbucketAuthorizeUrl(clientId, state)
  }
}

function beginSignInFailureMessage(provider: AccountProvider): string {
  switch (provider) {
    case 'github':
      return 'GitHub one-time-code sign-in needs an OAuth App client id with “Enable Device Flow” ticked (its callback URL is never used) — press “Sign in with GitHub” again and paste it in the setup step, add one under Preferences → Accounts → Browser sign-in apps, or sign in with a personal access token.'
    case 'gitlab':
      return 'GitLab browser sign-in needs an application id (redirect URI http://127.0.0.1:8765/callback) — press “Sign in with GitLab” again and paste it in the setup step, add one under Preferences → Accounts → Browser sign-in apps, or sign in with a personal access token.'
    case 'gitea':
      return 'Gitea browser sign-in needs an OAuth2 application client id (redirect URI http://127.0.0.1:8765/callback) — press “Sign in with Gitea” again and paste it in the setup step, add one under Preferences → Accounts → Browser sign-in apps, or sign in with a personal access token.'
    case 'bitbucket':
      return 'Bitbucket browser sign-in needs an OAuth consumer Key and Secret (callback URL http://127.0.0.1:8765/callback) — press “Sign in with Bitbucket” again and paste them in the setup step, add one under Preferences → Accounts → Browser sign-in apps, or sign in with an app password.'
  }
}

export async function beginSignIn(
  provider: AccountProvider,
  apiBase?: string
): Promise<SignInChallenge> {
  sweepExpired()
  closeProviderPending(provider)
  const config = await getAccountsConfig()
  const clientId =
    provider === 'github'
      ? config.githubClientId
      : provider === 'gitlab'
        ? config.gitlabClientId
        : provider === 'gitea'
          ? config.giteaClientId
          : config.bitbucketClientId
  if (
    clientId.length === 0 ||
    (provider === 'bitbucket' && config.bitbucketClientSecret.length === 0)
  ) {
    throw new Error(beginSignInFailureMessage(provider))
  }
  if (provider === 'bitbucket') {
    return beginBitbucketBrowser(BITBUCKET_API_BASE, clientId, config.bitbucketClientSecret)
  }
  const root = instanceRoot(
    apiBase,
    provider === 'github'
      ? 'https://github.com'
      : provider === 'gitlab'
        ? 'https://gitlab.com'
        : 'https://gitea.com'
  )
  const base = provider === 'github' ? normalizeGitHubApiBase(root) : root
  if (provider === 'gitlab') return beginGitLabBrowser(base, clientId)
  if (provider === 'gitea') return beginGiteaBrowser(base, clientId)
  return beginGitHubDevice(base, clientId)
}

function instanceRoot(apiBase: string | undefined, fallback: string): string {
  const value =
    apiBase === undefined || apiBase.trim().length === 0 ? fallback : apiBase.trim()
  const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`)
  const path = url.pathname
    .replace(/\/+$/, '')
    .replace(/\/api\/v3$/i, '')
    .replace(/\/api\/v4$/i, '')
    .replace(/\/api\/v1$/i, '')
  return `${url.origin}${path}`
}

async function pollGitHubDevice(entry: PendingSignIn): Promise<SignInStatus> {
  if (entry.deviceCode === undefined) {
    return { status: 'failed', message: 'This sign-in is no longer pending \u2014 start it again.' }
  }
  let res: Awaited<ReturnType<typeof formPost>>
  try {
    res = await formPost(
      `${githubSiteRoot(entry.apiBase)}/login/oauth/access_token`,
      {
        client_id: entry.clientId,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        device_code: entry.deviceCode
      }
    )
  } catch {
    entry.nextPollAt = Date.now() + entry.intervalMs
    return { status: 'pending' }
  }
  const error = str(res.json.error)
  if (error !== null) {
    switch (error) {
      case 'authorization_pending':
        entry.nextPollAt = Date.now() + entry.intervalMs
        return { status: 'pending' }
      case 'slow_down':
        entry.intervalMs += 5_000
        entry.nextPollAt = Date.now() + entry.intervalMs
        return { status: 'pending' }
      case 'expired_token':
        closeEntry(entry)
        return { status: 'failed', message: 'The device code expired before it was used. Start sign-in again.' }
      case 'access_denied':
        closeEntry(entry)
        return { status: 'failed', message: 'GitHub denied the sign-in. Start it again and approve the request.' }
      default:
        closeEntry(entry)
        return {
          status: 'failed',
          message: str(res.json.error_description) ?? `GitHub refused sign-in (${error}).`
        }
    }
  }
  const token = str(res.json.access_token)
  if (token === null) {
    closeEntry(entry)
    return { status: 'failed', message: 'GitHub returned no access token.' }
  }
  const expiresAt =
    typeof res.json.expires_in === 'number' && res.json.expires_in > 0
      ? Date.now() + res.json.expires_in * 1000
      : null
  return finishGitHub(entry, token, str(res.json.refresh_token), expiresAt)
}

async function finishGitHub(
  entry: PendingSignIn,
  token: string,
  refreshToken: string | null = null,
  expiresAt: number | null = null
): Promise<SignInStatus> {
  const identity = await githubClient.validate(entry.apiBase, token, 'oauth')
  const credential: AccountCredential = { token, refreshToken, expiresAt, clientId: entry.clientId }
  const account = await addAccount({
    provider: 'github',
    apiBase: entry.apiBase,
    authKind: 'oauth',
    identity,
    credential
  })
  closeEntry(entry)
  return { status: 'signed-in', account }
}

async function pollGitLab(entry: PendingSignIn): Promise<SignInStatus> {
  if (entry.denied !== undefined) {
    const message = entry.denied
    closeEntry(entry)
    return { status: 'failed', message }
  }
  if (entry.code === undefined) return { status: 'pending' }
  const res = await formPost(`${entry.apiBase}/oauth/token`, {
    grant_type: 'authorization_code',
    client_id: entry.clientId,
    code: entry.code,
    code_verifier: entry.verifier ?? '',
    redirect_uri: OAUTH_REDIRECT_URI
  })
  const token = str(res.json.access_token)
  if (!res.ok || token === null) {
    const detail = providerErrorMessage('GitLab', res)
    closeEntry(entry)
    return {
      status: 'failed',
      message: `${detail} If this persists, sign in with a token instead.`
    }
  }
  const expiresIn =
    typeof res.json.expires_in === 'number' && res.json.expires_in > 0
      ? res.json.expires_in
      : 7200
  const credential: AccountCredential = {
    token,
    refreshToken: str(res.json.refresh_token),
    expiresAt: Date.now() + expiresIn * 1000,
    clientId: entry.clientId
  }
  const identity = await gitlabClient.validate(entry.apiBase, token, 'oauth')
  const account = await addAccount({
    provider: 'gitlab',
    apiBase: entry.apiBase,
    authKind: 'oauth',
    identity,
    credential
  })
  closeEntry(entry)
  return { status: 'signed-in', account }
}

async function pollGitea(entry: PendingSignIn): Promise<SignInStatus> {
  if (entry.denied !== undefined) {
    const message = entry.denied
    closeEntry(entry)
    return { status: 'failed', message }
  }
  if (entry.code === undefined) return { status: 'pending' }
  const res = await formPost(`${entry.apiBase}/login/oauth/access_token`, {
    grant_type: 'authorization_code',
    client_id: entry.clientId,
    code: entry.code,
    code_verifier: entry.verifier ?? '',
    redirect_uri: OAUTH_REDIRECT_URI
  })
  let token = str(res.json.access_token) ?? str(res.json.accessToken)
  let refreshToken = str(res.json.refresh_token) ?? str(res.json.refreshToken)
  let rawExpiry: unknown = res.json.expires_in ?? res.json.expiresIn
  if (token === null) {
    const params = new URLSearchParams(res.text)
    token = str(params.get('access_token')) ?? str(params.get('accessToken'))
    if (refreshToken === null) refreshToken = str(params.get('refresh_token'))
    const expiryParam = params.get('expires_in') ?? params.get('expiresIn')
    if (expiryParam !== null) rawExpiry = Number(expiryParam)
  }
  if (token === null) {
    const detail = providerErrorMessage('Gitea', res)
    closeEntry(entry)
    return {
      status: 'failed',
      message: `${detail} If this persists, sign in with a token instead.`
    }
  }
  const expiresIn = typeof rawExpiry === 'number' && rawExpiry > 0 ? rawExpiry : 7200
  const credential: AccountCredential = {
    token,
    refreshToken,
    expiresAt: Date.now() + expiresIn * 1000,
    clientId: entry.clientId
  }
  const identity = await giteaClient.validate(entry.apiBase, token, 'oauth')
  const account = await addAccount({
    provider: 'gitea',
    apiBase: entry.apiBase,
    authKind: 'oauth',
    identity,
    credential
  })
  closeEntry(entry)
  return { status: 'signed-in', account }
}

async function pollBitbucket(entry: PendingSignIn): Promise<SignInStatus> {
  if (entry.denied !== undefined) {
    const message = entry.denied
    closeEntry(entry)
    return { status: 'failed', message }
  }
  if (entry.code === undefined) return { status: 'pending' }
  const basic = Buffer.from(`${entry.clientId}:${entry.clientSecret ?? ''}`).toString('base64')
  const res = await apiFetch('https://bitbucket.org/site/oauth2/access_token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
      Authorization: `Basic ${basic}`
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: entry.code
    }).toString()
  })
  const token = str(res.json.access_token)
  if (!res.ok || token === null) {
    const detail = providerErrorMessage('Bitbucket', res)
    closeEntry(entry)
    return {
      status: 'failed',
      message: `${detail} If this persists, sign in with an app password instead.`
    }
  }
  const rawExpiry = res.json.expires_in
  const expiresIn = typeof rawExpiry === 'number' && rawExpiry > 0 ? rawExpiry : 7200
  const credential: AccountCredential = {
    token,
    refreshToken: str(res.json.refresh_token),
    expiresAt: Date.now() + expiresIn * 1000,
    clientId: entry.clientId
  }
  const identity = await bitbucketClient.validate(entry.apiBase, token, 'oauth')
  const account = await addAccount({
    provider: 'bitbucket',
    apiBase: entry.apiBase,
    authKind: 'oauth',
    identity,
    credential
  })
  closeEntry(entry)
  return { status: 'signed-in', account }
}

export async function pollSignIn(requestId: string): Promise<SignInStatus> {
  const entry = pending.get(requestId)
  if (entry === undefined) {
    sweepExpired()
    return { status: 'failed', message: 'This sign-in is no longer pending \u2014 start it again.' }
  }
  if (entry.expiresAt <= Date.now()) {
    closeEntry(entry)
    return {
      status: 'failed',
      message:
        entry.provider === 'github'
          ? 'The sign-in expired before it was approved. Start it again.'
          : 'The sign-in took too long and expired. Start it again.'
    }
  }
  if (entry.kind === 'github-device' && Date.now() < entry.nextPollAt) {
    return { status: 'pending' }
  }
  if (entry.kind === 'github-device') return pollGitHubDevice(entry)
  if (entry.kind === 'gitea-browser') return pollGitea(entry)
  if (entry.kind === 'bitbucket-browser') return pollBitbucket(entry)
  return pollGitLab(entry)
}

export function cancelSignIn(requestId: string): void {
  const entry = pending.get(requestId)
  if (entry !== undefined) closeEntry(entry)
}
