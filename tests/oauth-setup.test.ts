import { describe, expect, it } from 'vitest'
import {
  appRegistrationUrl,
  appSetupSteps,
  deviceStartFailureMessage,
  oauthInstanceLabel,
  oauthInstanceRoot,
  OAUTH_CALLBACK_URL
} from '../src/shared/oauth-setup'
import { OAUTH_REDIRECT_URI, DEFAULT_GITHUB_CLIENT_ID } from '../src/main/providers/config'

describe('DEFAULT_GITHUB_CLIENT_ID', () => {
  it('ships a device-flow id so the GitHub button shows a code with no setup', () => {
    expect(DEFAULT_GITHUB_CLIENT_ID.trim().length).toBeGreaterThan(0)
  })
})

describe('OAUTH_CALLBACK_URL', () => {
  it('is the exact redirect the loopback server listens for', () => {
    expect(OAUTH_CALLBACK_URL).toBe(OAUTH_REDIRECT_URI)
  })
})

describe('oauthInstanceRoot', () => {
  it('falls back to the provider cloud host when no instance is given', () => {
    expect(oauthInstanceRoot('github')).toBe('https://github.com')
    expect(oauthInstanceRoot('gitlab', '   ')).toBe('https://gitlab.com')
    expect(oauthInstanceRoot('gitlab', undefined)).toBe('https://gitlab.com')
  })

  it('adds the scheme and trims the API suffix, like the sign-in flow does', () => {
    expect(oauthInstanceRoot('github', 'github.corp.example/')).toBe(
      'https://github.corp.example'
    )
    expect(oauthInstanceRoot('github', 'https://ghe.corp.example/api/v3')).toBe(
      'https://ghe.corp.example'
    )
    expect(oauthInstanceRoot('gitlab', 'gitlab.example.com/')).toBe(
      'https://gitlab.example.com'
    )
    expect(oauthInstanceRoot('gitlab', 'https://gl.example/api/v4')).toBe(
      'https://gl.example'
    )
  })

  it('keeps a subpath root and a non-default port', () => {
    expect(oauthInstanceRoot('github', 'https://ghe.corp.example/base/')).toBe(
      'https://ghe.corp.example/base'
    )
    expect(oauthInstanceRoot('gitlab', 'http://gl.localhost:8080')).toBe(
      'http://gl.localhost:8080'
    )
  })

  it('reads an unparsable instance as the cloud host rather than a broken URL', () => {
    expect(oauthInstanceRoot('github', '::::')).toBe('https://github.com')
  })

  it('falls back to the gitea and bitbucket cloud hosts and trims their API suffixes', () => {
    expect(oauthInstanceRoot('gitea')).toBe('https://gitea.com')
    expect(oauthInstanceRoot('bitbucket')).toBe('https://bitbucket.org')
    expect(oauthInstanceRoot('gitea', 'gitea.example.com/api/v1')).toBe(
      'https://gitea.example.com'
    )
    expect(oauthInstanceRoot('bitbucket', 'bitbucket.example.com')).toBe(
      'https://bitbucket.example.com'
    )
  })
})

describe('oauthInstanceLabel', () => {
  it('names the cloud host by default and the instance host otherwise', () => {
    expect(oauthInstanceLabel('github')).toBe('github.com')
    expect(oauthInstanceLabel('gitlab')).toBe('gitlab.com')
    expect(oauthInstanceLabel('gitea')).toBe('gitea.com')
    expect(oauthInstanceLabel('bitbucket')).toBe('bitbucket.org')
    expect(oauthInstanceLabel('gitlab', 'GitLab.Example.com/')).toBe(
      'gitlab.example.com'
    )
    expect(oauthInstanceLabel('github', 'ghe.corp.example/base')).toBe(
      'ghe.corp.example'
    )
  })
})

describe('appRegistrationUrl', () => {
  it('goes straight to the creation form on the cloud hosts', () => {
    expect(appRegistrationUrl('github')).toBe(
      'https://github.com/settings/applications/new'
    )
    expect(appRegistrationUrl('gitlab')).toBe(
      'https://gitlab.com/-/user_settings/applications'
    )
    expect(appRegistrationUrl('gitea')).toBe(
      'https://gitea.com/user/settings/applications'
    )
  })

  it('sends bitbucket to the Atlassian OAuth-consumer docs, not a form', () => {
    expect(appRegistrationUrl('bitbucket')).toBe(
      'https://support.atlassian.com/bitbucket-cloud/docs/use-oauth-on-bitbucket-cloud/'
    )
  })

  it('opens the developer-settings listing on an instance', () => {
    expect(appRegistrationUrl('github', 'github.corp.example')).toBe(
      'https://github.corp.example/settings/developer/applications'
    )
    expect(appRegistrationUrl('gitlab', 'gitlab.example.com')).toBe(
      'https://gitlab.example.com/-/user_settings/applications'
    )
    expect(appRegistrationUrl('gitea', 'gitea.example.com')).toBe(
      'https://gitea.example.com/user/settings/applications'
    )
    expect(appRegistrationUrl('github', 'https://ghe.corp.example/api/v3')).toBe(
      'https://ghe.corp.example/settings/developer/applications'
    )
  })
})

describe('deviceStartFailureMessage', () => {
  it('blames the server, not the client id, on a 5xx', () => {
    const msg = deviceStartFailureMessage('https://github.com', 500)
    expect(msg).toContain('github.com errored (HTTP 500)')
    expect(msg).toContain('server error')
    expect(msg).toContain('personal access token')
    expect(msg).not.toContain('Enable Device Flow')
  })

  it('still blames the client id on a 404 from the cloud host', () => {
    const msg = deviceStartFailureMessage('https://github.com', 404)
    expect(msg).toContain('refused the device sign-in start (HTTP 404)')
    expect(msg).toContain('Enable Device Flow')
  })

  it('names the instance in both flavors', () => {
    expect(deviceStartFailureMessage('https://ghe.corp.example', 404)).toContain(
      'ghe.corp.example has no OAuth App'
    )
    const msg = deviceStartFailureMessage('https://ghe.corp.example', 502)
    expect(msg).toContain('ghe.corp.example errored (HTTP 502)')
    expect(msg).not.toContain('Enable Device Flow')
  })
})

describe('appSetupSteps', () => {
  it('gives GitHub the Device Flow tick box, no callback, and the secret note', () => {
    const steps = appSetupSteps('github')
    expect(steps).toHaveLength(4)
    expect(steps.join('\n')).not.toContain('127.0.0.1:8765')
    expect(steps.some(s => s.includes('Enable Device Flow'))).toBe(true)
    expect(steps.some(s => s.includes('Client ID'))).toBe(true)
    expect(steps[0]).toContain('github.com')
  })

  it('gives GitLab the callback, the confidential flag and the api scope', () => {
    const steps = appSetupSteps('gitlab')
    expect(steps).toHaveLength(4)
    expect(steps.join('\n')).toContain('http://127.0.0.1:8765/callback')
    expect(steps.some(s => /Confidential/i.test(s))).toBe(true)
    expect(steps.some(s => s.includes('api'))).toBe(true)
  })

  it('gives Gitea the callback and the public PKCE client note', () => {
    const steps = appSetupSteps('gitea')
    expect(steps).toHaveLength(4)
    expect(steps.join('\n')).toContain('http://127.0.0.1:8765/callback')
    expect(steps.some(s => s.includes('PKCE'))).toBe(true)
    expect(steps.some(s => s.includes('Client ID'))).toBe(true)
  })

  it('gives Bitbucket the callback and the Key plus Secret note', () => {
    const steps = appSetupSteps('bitbucket')
    expect(steps).toHaveLength(4)
    expect(steps.join('\n')).toContain('http://127.0.0.1:8765/callback')
    expect(steps.some(s => s.includes('Key'))).toBe(true)
    expect(steps.some(s => s.includes('Secret'))).toBe(true)
  })

  it('names the instance the id will be registered on', () => {
    expect(appSetupSteps('gitlab', 'gl.corp.example')[0]).toContain(
      'gl.corp.example'
    )
    expect(appSetupSteps('github', 'ghe.corp.example')[0]).toContain(
      'ghe.corp.example'
    )
    expect(appSetupSteps('gitea', 'gitea.corp.example')[0]).toContain(
      'gitea.corp.example'
    )
  })
})
