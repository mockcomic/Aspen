import type { JSX } from 'react'
import { useEffect, useState } from 'react'
import type {
  AccountInfo,
  AccountProvider,
  RemoteRepository,
  RemoteRepoSort
} from '../../../shared/models'
import {
  appRegistrationUrl,
  appSetupSteps,
  oauthInstanceLabel,
  OAUTH_CALLBACK_URL
} from '../../../shared/oauth-setup'
import { call } from '../api'
import { useStore, useStoreState } from '../store'
import { isPlainEnter } from '../keys'
import { relativeTime } from '../time'

const TOKEN_PAGES: Record<AccountProvider, string> = {
  github: 'https://github.com/settings/tokens',
  gitlab: 'https://gitlab.com/-/user_settings/personal_access_tokens',
  gitea: 'https://gitea.com/user/settings/applications',
  bitbucket: 'https://id.atlassian.com/manage-profile/security/app-passwords'
}

function providerLabel(account: Pick<AccountInfo, 'provider' | 'apiBase'>): string {
  switch (account.provider) {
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

function cloudHostsFor(provider: AccountProvider): string[] {
  switch (provider) {
    case 'github':
      return ['api.github.com', 'github.com', 'www.github.com']
    case 'gitlab':
      return ['gitlab.com']
    case 'gitea':
      return ['gitea.com', 'codeberg.org', 'www.codeberg.org']
    case 'bitbucket':
      return ['api.bitbucket.org', 'bitbucket.org', 'www.bitbucket.org']
  }
}

function instanceLabel(account: AccountInfo): string | null {
  const cloud = cloudHostsFor(account.provider)
  try {
    const host = new URL(account.apiBase).hostname.toLowerCase()
    return cloud.includes(host) ? null : host
  } catch {
    return account.apiBase
  }
}

function profileUrl(account: AccountInfo): string | null {
  try {
    const url = new URL(account.apiBase)
    if (account.provider === 'github') {
      if (url.hostname.toLowerCase() === 'api.github.com') {
        return `https://github.com/${encodeURIComponent(account.login)}`
      }
      const root = url.origin + url.pathname.replace(/\/+$/, '').replace(/\/api\/v3$/i, '')
      return `${root}/${encodeURIComponent(account.login)}`
    }
    if (account.provider === 'bitbucket') {
      return `https://bitbucket.org/${encodeURIComponent(account.login)}`
    }
    if (account.provider === 'gitea') {
      const root =
        url.origin + url.pathname.replace(/\/+$/, '').replace(/\/api\/v1$/i, '')
      return `${root}/${encodeURIComponent(account.login)}`
    }
    return `${url.origin}/${encodeURIComponent(account.login)}`
  } catch {
    return null
  }
}

function initials(name: string): string {
  const cleaned = name.trim()
  if (cleaned.length === 0) return '?'
  const parts = cleaned.split(/[\s._\-/]+/).filter(p => p.length > 0)
  const first = parts[0][0]
  const second = parts.length > 1 ? parts[1][0] : ''
  return (first + second).toUpperCase()
}

function AccountAvatar({ account }: { account: AccountInfo }): JSX.Element {
  const state = useStoreState()
  const src = state.avatars[account.id]
  if (typeof src === 'string') {
    return <img className="account-avatar" src={src} alt="" draggable={false} />
  }
  return (
    <span className="account-avatar" aria-hidden="true">
      {initials(account.displayName || account.login)}
    </span>
  )
}

export function AccountList(): JSX.Element {
  const state = useStoreState()
  const store = useStore()
  const accounts = state.accounts

  if (accounts.length === 0) {
    return (
      <p className="accounts-empty">
        No accounts yet — sign in below to browse and clone your repositories.
      </p>
    )
  }
  return (
    <div className="account-list">
      {accounts.map(account => {
        const instance = instanceLabel(account)
        const profile = profileUrl(account)
        return (
          <div className="account-row" key={account.id}>
            <AccountAvatar account={account} />
            <span className="account-who">
              <span className="account-name">
                {account.displayName || account.login}
              </span>
              <span className="account-sub mono">
                @{account.login} · {providerLabel(account)}
                {instance !== null ? ` · ${instance}` : ''}
              </span>
            </span>
            {profile !== null && (
              <button
                className="mini link"
                title={`Open ${account.login} on ${providerLabel(account)}`}
                onClick={() => void call('openExternal', profile)}
              >
                Profile
              </button>
            )}
            <span className="account-chip">
              {account.authKind === 'pat'
                ? 'Token'
                : account.provider === 'github'
                  ? 'Device code'
                  : 'Browser'}
            </span>
            <button
              className="mini danger"
              onClick={() => void store.signOut(account.id)}
              title="Remove the account and delete its stored token"
            >
              Sign out
            </button>
          </div>
        )
      })}
    </div>
  )
}

export function SignInPanel({
  onSuccess
}: {
  onSuccess?: (account: AccountInfo) => void
}): JSX.Element {
  const state = useStoreState()
  const store = useStore()
  const [provider, setProvider] = useState<AccountProvider>('github')
  const [token, setToken] = useState('')
  const [instance, setInstance] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [setupFor, setSetupFor] = useState<AccountProvider | null>(null)

  const support = state.settings?.accounts
  const challenge = state.signIn
  const error = state.signInError

  useEffect(() => {
    if (challenge === null) return
    setNotice(null)
  }, [challenge])

  const runFlow = (which: AccountProvider): void => {
    const trimmed = instance.trim()
    void store.startBrowserSignIn(which, trimmed.length > 0 ? trimmed : undefined)
  }

  const startBrowser = (which: AccountProvider): void => {
    setNotice(null)
    const configured =
      support != null &&
      (which === 'github'
        ? support.hasGitHubClientId
        : which === 'gitlab'
          ? support.hasGitLabClientId
          : which === 'gitea'
            ? support.hasGiteaClientId
            : support.hasBitbucketClientId && support.hasBitbucketClientSecret)
    if (!configured) {
      setSetupFor(which)
      return
    }
    setSetupFor(null)
    runFlow(which)
  }

  const submitToken = (): void => {
    if (token.trim().length === 0) return
    setBusy(true)
    setNotice(null)
    void store
      .signInWithToken(provider, token, instance)
      .then(result => {
        setNotice(result.message)
        if (result.ok) {
          setToken('')
          if (result.account !== null) onSuccess?.(result.account)
        }
      })
      .finally(() => setBusy(false))
  }

  return (
    <div className="signin-panel">
      {challenge === null ? (
        <>
          {setupFor === null ? (
            <div className="signin-browser">
              <button
                className="btn"
                onClick={() => startBrowser('github')}
                title={
                  support && !support.hasGitHubClientId
                    ? 'GitHub one-time-code sign-in (the device flow) — needs a free OAuth App id first, which the next step asks for. Or use a personal access token below.'
                    : 'GitHub one-time-code sign-in (the device flow): type a short code at github.com/login/device. Or use a personal access token below.'
                }
              >
                Sign in with GitHub
              </button>
              <button
                className="btn"
                onClick={() => startBrowser('gitlab')}
                title={
                  support && !support.hasGitLabClientId
                    ? 'GitLab OAuth with PKCE — needs a free application id first, which the next step asks for.'
                    : 'GitLab OAuth with PKCE; the instance is the URL below when you fill it in.'
                }
              >
                Sign in with GitLab
              </button>
              <button
                className="btn"
                onClick={() => startBrowser('gitea')}
                title={
                  support && !support.hasGiteaClientId
                    ? 'Gitea OAuth with PKCE — needs a free OAuth2 application client id first, which the next step asks for.'
                    : 'Gitea OAuth with PKCE; the instance is the URL below when you fill it in.'
                }
              >
                Sign in with Gitea
              </button>
              <button
                className="btn"
                onClick={() => startBrowser('bitbucket')}
                title={
                  support && !(support.hasBitbucketClientId && support.hasBitbucketClientSecret)
                    ? 'Bitbucket OAuth — needs a free OAuth consumer Key and Secret first, which the next step asks for.'
                    : 'Bitbucket OAuth; Bitbucket Cloud only.'
                }
              >
                Sign in with Bitbucket
              </button>
            </div>
          ) : (
            <SignInAppSetup
              provider={setupFor}
              instance={instance}
              onCancel={() => setSetupFor(null)}
              onSaved={() => {
                setSetupFor(null)
                runFlow(setupFor)
              }}
            />
          )}
          {error !== null && <p className="signin-error">{error}</p>}
          {notice !== null && <p className="signin-notice">{notice}</p>}
        </>
      ) : (
        <>
          <BrowserSignInProgress
            onCopy={async (text: string): Promise<void> => {
            await call('writeClipboard', text)
            setNotice('Code copied.')
          }}
          onUseOwnApp={(): void => {
            store.cancelBrowserSignIn()
            setSetupFor('github')
          }}
        />
          {}
          {notice !== null && <p className="signin-notice">{notice}</p>}
        </>
      )}

      {challenge === null && (
        <div className="signin-token">
          <div className="row">
            <select
              className="signin-provider"
              value={provider}
              onChange={e => setProvider(e.target.value as AccountProvider)}
              aria-label="Provider"
            >
              <option value="github">GitHub</option>
              <option value="gitlab">GitLab</option>
              <option value="gitea">Gitea</option>
              <option value="bitbucket">Bitbucket</option>
            </select>
            <input
              className="signin-token-input"
              type="password"
              placeholder="Personal access token"
              value={token}
              onChange={e => setToken(e.target.value)}
              onKeyDown={e => {
                if (isPlainEnter(e)) submitToken()
              }}
            />
            <button
              className="btn primary"
              disabled={busy || token.trim().length === 0}
              onClick={submitToken}
            >
              {busy ? 'Checking…' : 'Sign in'}
            </button>
          </div>
          <input
            className="signin-instance"
            placeholder={
              provider === 'github'
                ? 'Enterprise base URL (optional) — e.g. github.corp.example.com'
                : provider === 'gitlab'
                  ? 'Self-hosted instance (optional) — e.g. gitlab.example.com'
                  : provider === 'gitea'
                    ? 'Instance URL (optional) — e.g. codeberg.org, or your Gitea/Forgejo host'
                    : 'Bitbucket Cloud only — the instance field is not used'
            }
            value={instance}
            onChange={e => setInstance(e.target.value)}
          />
          <span className="field-hint">
            {provider === 'github' ? (
              <>
                Scopes: GitHub classic needs <code>repo</code> (fine-grained:
                contents read).
              </>
            ) : provider === 'gitlab' ? (
              <>
                Scopes: GitLab needs <code>read_api</code> + <code>read_user</code>.
              </>
            ) : provider === 'gitea' ? (
              <>
                Scopes: Gitea needs <code>read:repository</code> +{' '}
                <code>write:repository</code>.
              </>
            ) : (
              <>Bitbucket uses an app password with repository read/write.</>
            )}{' '}
            <button
              className="mini link"
              onClick={() => void call('openExternal', TOKEN_PAGES[provider])}
            >
              Create a {providerLabel({ provider, apiBase: '' })} token
            </button>
          </span>
        </div>
      )}
    </div>
  )
}

function SignInAppSetup({
  provider,
  instance,
  onCancel,
  onSaved
}: {
  provider: AccountProvider
  instance: string
  onCancel: () => void
  onSaved: () => void
}): JSX.Element {
  const store = useStore()
  const [id, setId] = useState('')
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const save = (): void => {
    const trimmed = id.trim()
    const trimmedSecret = secret.trim()
    if (trimmed.length === 0 || busy) return
    if (provider === 'bitbucket' && trimmedSecret.length === 0) {
      setNotice('Bitbucket needs both the consumer Key and its Secret.')
      return
    }
    setBusy(true)
    setNotice(null)
    void store
      .saveSettings({
        accounts:
          provider === 'github'
            ? { githubClientId: trimmed }
            : provider === 'gitlab'
              ? { gitlabClientId: trimmed }
              : provider === 'gitea'
                ? { giteaClientId: trimmed }
                : { bitbucketClientId: trimmed, bitbucketClientSecret: trimmedSecret }
      })
      .then(saved => {
        if (saved === null) {
          setNotice(
            'Aspen could not store that id. Try again, or sign in with a token below.'
          )
          return
        }
        onSaved()
      })
      .finally(() => setBusy(false))
  }

  return (
    <div className="signin-setup">
      <p className="signin-setup-lede">
        {provider === 'github' ? (
          <>
            GitHub sign-in needs one free OAuth application on{' '}
            <strong>{oauthInstanceLabel(provider, instance)}</strong> — about a
            minute, once. The app only needs "Enable Device Flow": Aspen signs
            you in with the one-time code, never a browser redirect, and never
            needs the secret.
          </>
        ) : provider === 'gitlab' ? (
          <>
            GitLab sign-in needs one free OAuth application on{' '}
            <strong>{oauthInstanceLabel(provider, instance)}</strong> — about a
            minute, once, and Aspen never needs the secret.
          </>
        ) : provider === 'gitea' ? (
          <>
            Gitea sign-in needs one free OAuth2 application on{' '}
            <strong>{oauthInstanceLabel(provider, instance)}</strong> — about a
            minute, once. Aspen is a public PKCE client, so it never needs the
            secret.
          </>
        ) : (
          <>
            Bitbucket sign-in needs one free OAuth consumer on{' '}
            <strong>bitbucket.org</strong> — about a minute, once. Paste both
            the Key and the Secret; Bitbucket access tokens last about two
            hours, so Aspen refreshes them.
          </>
        )}
      </p>
      {provider !== 'github' && (
        <div className="signin-setup-callback">
          <code>{OAUTH_CALLBACK_URL}</code>
          <button
            className="mini"
            title="Copy the redirect URL to type into the registration form"
            onClick={() =>
              void call('writeClipboard', OAUTH_CALLBACK_URL).then(() =>
                setNotice('Callback URL copied.')
              )
            }
          >
            Copy
          </button>
          <button
            className="mini link"
            onClick={() =>
              void call('openExternal', appRegistrationUrl(provider, instance))
            }
          >
            Open the registration page
          </button>
        </div>
      )}
      {provider === 'github' && (
        <div className="signin-setup-callback">
          <button
            className="mini link"
            onClick={() =>
              void call('openExternal', appRegistrationUrl(provider, instance))
            }
          >
            Open the registration page
          </button>
        </div>
      )}
      <ol className="signin-setup-steps">
        {appSetupSteps(provider, instance).map(step => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <div className="row">
        <input
          className="signin-setup-id"
          placeholder={
            provider === 'github'
              ? 'Iv23li…'
              : provider === 'gitlab'
                ? 'app id…'
                : provider === 'gitea'
                  ? 'OAuth2 client id…'
                  : 'Consumer key…'
          }
          aria-label={
            provider === 'github'
              ? 'GitHub OAuth App client id'
              : provider === 'gitlab'
                ? 'GitLab application id'
                : provider === 'gitea'
                  ? 'Gitea OAuth2 client id'
                  : 'Bitbucket OAuth consumer key'
          }
          value={id}
          onChange={e => setId(e.target.value)}
          onKeyDown={e => {
            if (isPlainEnter(e)) save()
          }}
        />
        {provider === 'bitbucket' && (
          <input
            className="signin-setup-id"
            type="password"
            placeholder="Consumer secret…"
            aria-label="Bitbucket OAuth consumer secret"
            value={secret}
            onChange={e => setSecret(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') save()
            }}
          />
        )}
        <button
          className="btn primary"
          disabled={
            busy ||
            id.trim().length === 0 ||
            (provider === 'bitbucket' && secret.trim().length === 0)
          }
          onClick={save}
        >
          {busy ? 'Saving…' : 'Save & sign in'}
        </button>
        <button className="mini" onClick={onCancel}>
          Cancel
        </button>
      </div>
      <span className="field-hint">
        One id per provider: the optional instance field below picks the server
        this sign-in runs against, so a GitHub Enterprise or self-hosted GitLab
        server needs an application registered there (paste it here when you
        have one — it replaces the stored id). A personal access token needs
        none of this.
      </span>
      {notice !== null && <p className="signin-notice">{notice}</p>}
    </div>
  )
}

function BrowserSignInProgress({
  onCopy,
  onUseOwnApp
}: {
  onCopy: (text: string) => Promise<void>
  onUseOwnApp: () => void
}): JSX.Element {
  const state = useStoreState()
  const store = useStore()
  const challenge = state.signIn
  if (challenge === null) return <></>
  if (challenge.kind === 'github-device') {
    return (
      <div className="signin-progress">
        <p className="signin-progress-line">
          Enter this code at{' '}
          <button
            className="mini link"
            onClick={() => void call('openExternal', challenge.verificationUrl)}
          >
            github.com/login/device
          </button>
          :
        </p>
        <div className="signin-code-row">
          <code className="signin-code">{challenge.userCode}</code>
          <button className="mini" onClick={() => void onCopy(challenge.userCode)}>
            Copy
          </button>
        </div>
        <p className="signin-waiting">
          <span className="spinner" /> Waiting for you to approve the request…
        </p>
        <p className="signin-progress-alt">
          <button
            className="mini"
            title={'Register an OAuth application for Aspen and sign in through that instead — GitHub then names your app, and your approvals stop landing on the built-in one.'}
            onClick={onUseOwnApp}
          >
            Use your own OAuth App
          </button>{' '}
          <button className="mini" onClick={() => store.cancelBrowserSignIn()}>
            Cancel sign-in
          </button>
        </p>
      </div>
    )
  }
  return (
    <div className="signin-progress">
      <p className="signin-progress-line">
        <button
          className="mini link"
          onClick={() => void call('openExternal', challenge.authorizeUrl)}
        >
          Continue in your browser
        </button>{' '}
        — Aspen is listening on 127.0.0.1 for the GitLab redirect.
      </p>
      <p className="signin-waiting">
        <span className="spinner" /> Waiting for you to approve the request…
      </p>
      <p className="signin-progress-alt">
        <button className="mini" onClick={() => store.cancelBrowserSignIn()}>
          Cancel sign-in
        </button>
      </p>
    </div>
  )
}

export interface RepoPaneState {
  readonly items: ReadonlyArray<RemoteRepository>
  readonly nextCursor: string | null
  readonly loading: boolean
  readonly error: string | null
}

export const EMPTY_PANE: RepoPaneState = {
  items: [],
  nextCursor: null,
  loading: false,
  error: null
}

type VisibilityFilter = 'all' | 'public' | 'private'

const SORT_LABELS: ReadonlyArray<{ value: RemoteRepoSort; label: string }> = [
  { value: 'pushed', label: 'Most recent activity' },
  { value: 'created', label: 'Recently created' },
  { value: 'name', label: 'Name A–Z' }
]

export function RemoteRepoPane({
  account,
  pane,
  search,
  pendingSearch,
  onSearch,
  sort,
  onSort,
  onRefresh,
  onLoadMore,
  onPick,
  pickedCloneUrl
}: {
  account: AccountInfo
  pane: RepoPaneState
  search: string
  /** True while the loaded page came from a different query than `search`,
      i.e. the keystroke is debouncing or its request is in flight. */
  pendingSearch: boolean
  onSearch: (value: string) => void
  sort: RemoteRepoSort
  onSort: (value: RemoteRepoSort) => void
  onRefresh: () => void
  onLoadMore: () => void
  onPick: (repo: RemoteRepository) => void
  pickedCloneUrl: string
}): JSX.Element {
  const [visibility, setVisibility] = useState<VisibilityFilter>('all')
  const needle = search.trim().toLowerCase()
  const visible = pane.items.filter(r => {
    if (visibility === 'public' && r.isPrivate) return false
    if (visibility === 'private' && !r.isPrivate) return false
    return (
      needle.length === 0 ||
      r.fullName.toLowerCase().includes(needle) ||
      (r.description ?? '').toLowerCase().includes(needle)
    )
  })

  // A keystroke is acknowledged where the keystroke happened: the field carries
  // the spinner through the debounce and the request, so the box is never
  // silent while the list behind it is about to change.
  const searching = pane.loading || pendingSearch
  const filtering = needle.length > 0 || visibility !== 'all'
  // …and once the answer is in, it answers with a number. The count is the
  // proof the query landed, and aria-live carries it out of the visual layer.
  const countLabel = filtering
    ? `${visible.length} of ${pane.items.length} shown`
    : `${visible.length} ${visible.length === 1 ? 'repository' : 'repositories'}`
  // Only while there is a list to count: a query that found nothing already
  // says so in the empty state below, and two labels for the same zero would
  // only make the reader wonder which one is lying.
  const showCount = pane.error === null && pane.items.length > 0
  const firstPage = pane.loading && pane.items.length === 0 && pane.error === null

  return (
    <div className="remote-pane" aria-busy={searching}>
      {/* Finding a repository is this pane's primary verb, so the field owns
          the whole first row — magnifier at its fore, its own pending / clear
          slot at the trailing edge. The chips, the ordering and the reload are
          the secondary band underneath, where until now they crowded it. */}
      <div className="remote-search-row" role="search">
        <svg className="remote-search-icon" width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="7" cy="7" r="4.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M10.3 10.3 13.6 13.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
        <input
          type="search"
          className="remote-search"
          placeholder={`Search ${providerLabel(account)} repositories`}
          aria-label={`Search ${providerLabel(account)} repositories`}
          value={search}
          onChange={e => onSearch(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Escape' && search.length > 0) {
              // Clear the query first; a second Escape closes the dialog.
              e.stopPropagation()
              onSearch('')
            }
          }}
        />
        <span className="remote-search-status">
          {searching ? (
            <span className="spinner" aria-hidden="true" />
          ) : search.length > 0 ? (
            <button
              className="remote-search-clear"
              onClick={() => onSearch('')}
              aria-label="Clear search"
              title="Clear search"
            >
              ×
            </button>
          ) : null}
        </span>
      </div>
      <div className="remote-filter-row">
        <span className="repo-filter-chips" role="group" aria-label="Filter by visibility">
          {(['all', 'public', 'private'] as const).map(value => (
            <button
              key={value}
              className={`chip-toggle${visibility === value ? ' active' : ''}`}
              aria-pressed={visibility === value}
              onClick={() => setVisibility(value)}
            >
              {value === 'all' ? 'All' : value === 'public' ? 'Public' : 'Private'}
            </button>
          ))}
        </span>
        {showCount && <span className="remote-count" aria-live="polite">{countLabel}</span>}
        <span className="remote-filter-actions">
          {account.provider === 'github' && (
            <select
              className="remote-sort"
              value={sort}
              onChange={e => {
                const next = e.target.value
                if (next === 'pushed' || next === 'created' || next === 'name') onSort(next)
              }}
              aria-label="Sort repositories"
              title="Order the provider-side listing"
            >
              {SORT_LABELS.map(entry => (
                <option key={entry.value} value={entry.value}>
                  {entry.label}
                </option>
              ))}
            </select>
          )}
          <button
            className="btn"
            disabled={pane.loading}
            onClick={onRefresh}
            title="Reload this account's first page of repositories"
          >
            Refresh
          </button>
        </span>
      </div>
      {pane.error !== null && <p className="remote-error">{pane.error}</p>}
      {pane.items.length === 0 && !pane.loading && pane.error === null && (
        <p className="remote-empty">
          {needle.length > 0 ? (
            <>No repositories matching "{search.trim()}" for @{account.login}.</>
          ) : (
            <>
              No repositories visible for @{account.login}. Fetch the first page with{' '}
              <strong>Refresh</strong>, or sign in with a token that has read access to all of
              your repositories.
            </>
          )}
        </p>
      )}
      <div className="remote-list" role="listbox" aria-label="Repositories">
        {visible.map(repo => (
          <button
            key={`${repo.accountId}:${repo.fullName}`}
            role="option"
            aria-selected={pickedCloneUrl === repo.cloneUrl}
            className={`remote-repo${pickedCloneUrl === repo.cloneUrl ? ' picked' : ''}`}
            title={repo.description ?? repo.webUrl}
            onClick={() => onPick(repo)}
          >
            <span className="remote-repo-name mono">
              <span className="remote-repo-owner">{repo.fullName.slice(0, repo.fullName.length - repo.name.length)}</span>
              <span className="remote-repo-leaf">{repo.name}</span>
            </span>
            {repo.isPrivate && <span className="repo-badge">private</span>}
            <span className="remote-repo-time">
              {repo.pushedAt === null ? '' : relativeTime(repo.pushedAt)}
            </span>
          </button>
        ))}
        {firstPage &&
          [0, 1, 2].map(i => <div key={i} className="remote-skeleton" aria-hidden="true" />)}
      </div>
      {pane.loading && pane.items.length > 0 && (
        <p className="remote-loading">
          <span className="spinner" /> loading…
        </p>
      )}
      {pane.nextCursor !== null && (
        <p>
          <button className="mini" disabled={pane.loading} onClick={onLoadMore}>
            Load more…
          </button>
        </p>
      )}
    </div>
  )
}
