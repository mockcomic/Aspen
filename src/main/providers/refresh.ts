import type { AccountCredential } from '../accounts'
import { apiFetch, str } from './http'

export async function gitlabRefreshToken(
  apiBase: string,
  clientId: string,
  credential: AccountCredential
): Promise<AccountCredential | null> {
  if (clientId.length === 0 || credential.refreshToken === null) return null
  try {
    const res = await apiFetch(`${apiBase}/oauth/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json'
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: clientId,
        refresh_token: credential.refreshToken
      }).toString()
    })
    if (!res.ok) return null
    const token = str(res.json.access_token)
    if (token === null) return null
    const expiresIn =
      typeof res.json.expires_in === 'number' && res.json.expires_in > 0
        ? res.json.expires_in
        : 7200
    return {
      token,
      refreshToken: str(res.json.refresh_token) ?? credential.refreshToken,
      expiresAt: Date.now() + expiresIn * 1000,
      clientId: credential.clientId ?? null
    }
  } catch {
    return null
  }
}

export async function githubRefreshToken(
  siteRoot: string,
  clientId: string,
  credential: AccountCredential
): Promise<AccountCredential | null> {
  if (clientId.length === 0 || credential.refreshToken === null) return null
  try {
    const res = await apiFetch(`${siteRoot}/login/oauth/access_token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json'
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: clientId,
        refresh_token: credential.refreshToken
      }).toString()
    })
    if (!res.ok) return null
    const token = str(res.json.access_token)
    if (token === null) return null
    const expiresIn =
      typeof res.json.expires_in === 'number' && res.json.expires_in > 0
        ? res.json.expires_in
        : null
    return {
      token,
      refreshToken: str(res.json.refresh_token) ?? credential.refreshToken,
      expiresAt: expiresIn === null ? credential.expiresAt : Date.now() + expiresIn * 1000,
      clientId: credential.clientId ?? null
    }
  } catch {
    return null
  }
}

export async function giteaRefreshToken(
  apiBase: string,
  clientId: string,
  credential: AccountCredential
): Promise<AccountCredential | null> {
  if (clientId.length === 0 || credential.refreshToken === null) return null
  try {
    const res = await apiFetch(`${apiBase}/login/oauth/access_token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json'
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: clientId,
        refresh_token: credential.refreshToken
      }).toString()
    })
    if (!res.ok) return null
    const json = res.json
    const token = str(json.access_token) ?? str(json.accessToken)
    if (token === null) return null
    const rawExpiry = json.expires_in ?? json.expiresIn
    const expiresIn = typeof rawExpiry === 'number' && rawExpiry > 0 ? rawExpiry : null
    return {
      token,
      refreshToken: str(json.refresh_token) ?? str(json.refreshToken) ?? credential.refreshToken,
      expiresAt: expiresIn === null ? credential.expiresAt : Date.now() + expiresIn * 1000,
      clientId: credential.clientId ?? null
    }
  } catch {
    return null
  }
}

export async function bitbucketRefreshToken(
  clientId: string,
  clientSecret: string,
  credential: AccountCredential
): Promise<AccountCredential | null> {
  if (clientId.length === 0 || clientSecret.length === 0 || credential.refreshToken === null) {
    return null
  }
  try {
    const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64')
    const res = await apiFetch('https://bitbucket.org/site/oauth2/access_token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
        Authorization: `Basic ${basic}`
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: credential.refreshToken
      }).toString()
    })
    if (!res.ok) return null
    const token = str(res.json.access_token)
    if (token === null) return null
    const rawExpiry = res.json.expires_in
    const expiresIn = typeof rawExpiry === 'number' && rawExpiry > 0 ? rawExpiry : 7200
    return {
      token,
      refreshToken: str(res.json.refresh_token) ?? credential.refreshToken,
      expiresAt: Date.now() + expiresIn * 1000,
      clientId: credential.clientId ?? null
    }
  } catch {
    return null
  }
}
