import type { AccountProvider } from './models'

export const OAUTH_CALLBACK_URL = 'http://127.0.0.1:8765/callback'

const CLOUD_ROOT: Record<AccountProvider, string> = {
  github: 'https://github.com',
  gitlab: 'https://gitlab.com',
  gitea: 'https://gitea.com',
  bitbucket: 'https://bitbucket.org'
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
      .replace(/\/api\/v1$/i, '')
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
  if (provider === 'gitea') return `${root}/user/settings/applications`
  if (provider === 'bitbucket') {
    return 'https://support.atlassian.com/bitbucket-cloud/docs/use-oauth-on-bitbucket-cloud/'
  }
  return root === CLOUD_ROOT.github
    ? `${root}/settings/applications/new`
    : `${root}/settings/developer/applications`
}

export function deviceStartFailureMessage(root: string, status: number): string {
  if (status >= 500) {

    let host = root
    try {
      host = new URL(root).host
    } catch {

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
  if (provider === 'gitea') {
    return [
      `On ${host}, open User Settings → Applications and register a new OAuth2 application (the instance must have the built-in OAuth2 provider enabled).`,
      `Redirect URI: exactly ${OAUTH_CALLBACK_URL}.`,
      'Aspen is a public PKCE client — if the form offers a “Confidential Client” option, leave it unchecked; Aspen never needs the secret.',
      'Paste the Client ID below.'
    ]
  }
  if (provider === 'bitbucket') {
    return [
      `On bitbucket.org, open your workspace → Settings → Workspace settings → Apps and features → OAuth consumers, then select “Add consumer”.`,
      `Callback URL: exactly ${OAUTH_CALLBACK_URL} — Bitbucket redirects the one-time code there.`,
      'Any name works; the description is optional.',
      'Save, then paste both the Key (Client ID) and the Secret below — Bitbucket tokens are confidential and expire after about two hours.'
    ]
  }
  return [
    `On ${host}, create an application — any name.`,
    `Redirect URI: exactly ${OAUTH_CALLBACK_URL}.`,
    'Confidential: OFF — Aspen is a public PKCE client.',
    'Tick the api scope, then paste the numeric Application ID below.'
  ]
}
