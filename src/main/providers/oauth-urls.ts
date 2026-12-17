import { createHash, randomBytes } from 'crypto'

function base64url(buf: Buffer): string {
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

export function pkceMaterial(): {
  verifier: string
  challenge: string
  state: string
} {
  const verifier = base64url(randomBytes(32))
  const challenge = base64url(createHash('sha256').update(verifier).digest())
  return { verifier, challenge, state: randomBytes(16).toString('hex') }
}

export function gitlabAuthorizeUrl(
  instanceRoot: string,
  clientId: string,
  redirectUri: string,
  state: string,
  challenge: string
): string {
  return (
    `${instanceRoot}/oauth/authorize?response_type=code` +
    `&client_id=${encodeURIComponent(clientId)}` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&scope=api` +
    `&state=${state}` +
    `&code_challenge=${challenge}` +
    `&code_challenge_method=S256`
  )
}

export function giteaAuthorizeUrl(
  instanceRoot: string,
  clientId: string,
  redirectUri: string,
  state: string,
  challenge: string
): string {
  return (
    `${instanceRoot}/login/oauth/authorize?response_type=code` +
    `&client_id=${encodeURIComponent(clientId)}` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&scope=${encodeURIComponent('read:user read:repository write:repository read:organization')}` +
    `&state=${state}` +
    `&code_challenge=${challenge}` +
    `&code_challenge_method=S256`
  )
}

export function bitbucketAuthorizeUrl(clientId: string, state: string): string {
  return (
    `https://bitbucket.org/site/oauth2/authorize?client_id=${encodeURIComponent(clientId)}` +
    `&response_type=code&state=${encodeURIComponent(state)}`
  )
}

export interface CallbackParams {
  readonly code: string | null
  readonly state: string | null
  readonly error: string | null
  readonly errorDescription: string | null
}

export function parseCallbackParams(requestUrl: string): CallbackParams {
  const url = new URL(requestUrl, `http://127.0.0.1`)
  return {
    code: url.searchParams.get('code'),
    state: url.searchParams.get('state'),
    error: url.searchParams.get('error'),
    errorDescription: url.searchParams.get('error_description')
  }
}
