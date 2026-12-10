import type { AccountProvider } from './models'


export const OAUTH_CALLBACK_URL = 'http://127.0.0.1:8765/callback'

const CLOUD_ROOT: Record<AccountProvider, string> = {
  github: 'https://github.com',
  gitlab: 'https://gitlab.com'
}

export function oauthInstanceRoot(
  provider: AccountProvider,
  instance?: string
): string {
  const value = (instance ?? '').trim()
  if (value.length === 0) return CLOUD_ROOT[provider]
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value)
    ? value
    : `https://${value}`
  try {
    const url = new URL(withScheme)
    const path = url.pathname
      .replace(/\/+$/, '')
      .replace(/\/api\/v3$/i, '')
      .replace(/\/api\/v4$/i, '')
    const root = `${url.origin}${path}`
    return root.length > 0 ? root : CLOUD_ROOT[provider]
  } catch {
    return CLOUD_ROOT[provider]
  }
}

export function oauthInstanceLabel(
  provider: AccountProvider,
  instance?: string
): string {
  const root = oauthInstanceRoot(provider, instance)
  try {
    return new URL(root).host.toLowerCase()
  } catch {
    return root
  }
}

export function appRegistrationUrl(
  provider: AccountProvider,
  instance?: string
): string {
  const root = oauthInstanceRoot(provider, instance)
  if (provider === 'gitlab') return `${root}/-/user_settings/applications`
  return root === CLOUD_ROOT.github
    ? `${root}/settings/applications/new`
    : `${root}/settings/developer/applications`
}

export function deviceStartFailureMessage(root: string, status: number): string {
  if (status >= 500) {
    // A 5xx from the device/code endpoint is the server failing, not a bad
    // client id — blaming the OAuth App here sends users on a wild goose chase.
    let host = root
    try {
      host = new URL(root).host
    } catch {
      /* keep the raw root as the label */
    }
    return (
      `${host} errored (HTTP ${status}) while starting the one-time-code sign-in — ` +
      `that is ${host}'s own server error, not your client id. ` +
      'Wait a few minutes and press “Sign in with GitHub” again, or sign in with a personal access token.'
    )
  }
  const hint =
    root.toLowerCase() === CLOUD_ROOT.github
      ? 'Check the OAuth App’s client id under Preferences → Accounts — it must have “Enable Device Flow” ticked.'
      : `${root} has no OAuth App with that id. Register one on that server — tick “Enable Device Flow”, the callback URL may be anything — and paste its id under Preferences → Accounts, or sign in with a personal access token.`
  return `GitHub refused the device sign-in start (HTTP ${status}). ${hint}`
}

export function appSetupSteps(
  provider: AccountProvider,
  instance?: string
): readonly string[] {
  const host = oauthInstanceLabel(provider, instance)
  if (provider === 'github') {
    return [
      `On ${host}, register a new OAuth application — any name, any homepage URL.`,
      'No callback URL is needed — Aspen signs you in with the one-time code (device flow), never a browser redirect.',
      'Tick “Enable Device Flow” — without it, the one-time-code sign-in cannot start.',
      'Paste the Client ID below. It is public by design; Aspen never needs the secret.'
    ]
  }
  return [
    `On ${host}, create an application — any name.`,
    `Redirect URI: exactly ${OAUTH_CALLBACK_URL}.`,
    'Confidential: OFF — Aspen is a public PKCE client.',
    'Tick the api scope, then paste the numeric Application ID below.'
  ]
}
