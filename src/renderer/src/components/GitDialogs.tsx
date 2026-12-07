import { useState, type JSX } from 'react'
import { call } from '../api'
import { COPILOT_APP_MARKETING_URL } from '../../../shared/copilot-app'
import { useStore, useStoreState } from '../store'
import { Dialog, Field } from './Dialog'

/**
 * GD's ui/install-git: shown when the git binary cannot be found.
 */
export function GitMissingDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()

  if (!state.gitMissing) return null

  return (
    <Dialog
      title="Git wasn't found"
      width={480}
      onClose={() => store.checkGit()}
      footer={
        <>
          <button className="btn" onClick={() => void store.checkGit()}>
            Try again
          </button>
          <button
            className="btn primary"
            onClick={() =>
              void call('openExternal', 'https://git-scm.com/downloads')
            }
          >
            Download Git
          </button>
        </>
      }
    >
      <p>
        Aspen runs the Git installation on this machine, but no <code>git</code>{' '}
        executable could be found on its PATH.
      </p>
      <ul>
        <li>
          Install Git from{' '}
          <a
            href="https://git-scm.com/downloads"
            onClick={e => {
              e.preventDefault()
              void call('openExternal', 'https://git-scm.com/downloads')
            }}
          >
            git-scm.com
          </a>
          , then restart Aspen.
        </li>
        <li>
          On Windows, Git for Windows also installs Git Credential Manager,
          which Aspen uses for host authentication.
        </li>
      </ul>
    </Dialog>
  )
}

/**
 * GD's ui/generic-git-auth: username/password prompt after an authentication
 * failure; the credentials go to `git credential approve`.
 */
export function GenericAuthDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')

  const prompt = state.authPrompt
  if (prompt === null) return null

  const submit = (): void => {
    if (username.trim().length === 0 || password.length === 0) return
    void store.submitGitAuth(username.trim(), password)
    setUsername('')
    setPassword('')
  }

  return (
    <Dialog
      title="Authentication required"
      width={440}
      onClose={() => store.closeAuthPrompt()}
      footer={
        <>
          <button className="btn" onClick={() => store.closeAuthPrompt()}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={username.trim().length === 0 || password.length === 0}
            onClick={submit}
          >
            Store & retry
          </button>
        </>
      }
    >
      <p className="muted">
        Git asked for credentials for{' '}
        <code>{prompt.repoPath}</code> and Aspen's stored tokens did not cover
        it. They will be handed to Git Credential Manager so future fetches,
        pulls and pushes reuse them.
      </p>
      <Field label="Username">
        <input
          value={username}
          onChange={e => setUsername(e.target.value)}
          autoComplete="username"
          aria-label="Git username"
        />
      </Field>
      <Field label="Password or token">
        <input
          type="password"
          value={password}
          onChange={e => setPassword(e.target.value)}
          autoComplete="current-password"
          aria-label="Git password"
        />
      </Field>
    </Dialog>
  )
}

/**
 * History ▸ Show reflog… — the HEAD reflog with ISO dates.
 */
export function ReflogDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()

  if (!state.reflogOpen) return null

  return (
    <Dialog
      title="Reflog"
      width={640}
      onClose={() => store.setReflogOpen(false)}
      footer={
        <button className="btn" onClick={() => store.setReflogOpen(false)}>
          Close
        </button>
      }
    >
      {state.reflogLoading && (
        <div className="sidebar-message">Loading reflog…</div>
      )}
      {!state.reflogLoading && state.reflogEntries.length === 0 && (
        <div className="sidebar-message">
          No reflog entries — this repository has no HEAD history yet.
        </div>
      )}
      {!state.reflogLoading && state.reflogEntries.length > 0 && (
        <div className="reflog-list">
          {state.reflogEntries.map((entry, i) => (
            <div className="reflog-row" key={`${entry.sha}-${i}`}>
              <code className="reflog-sha">{entry.sha.slice(0, 7)}</code>
              <span className="reflog-ref">{entry.ref}</span>
              <span className="reflog-message">{entry.message}</span>
            </div>
          ))}
        </div>
      )}
    </Dialog>
  )
}

/**
 * GD's LFSAttributeMismatch / InitializeLFS failure: the repo declares LFS
 * files but git-lfs is not installed.
 */
export function LfsMissingDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()

  if (!state.lfsMissing) return null

  return (
    <Dialog
      title="Git LFS isn't installed"
      width={480}
      onClose={() => store.setLfsMissing(false)}
      footer={
        <>
          <button className="btn" onClick={() => store.setLfsMissing(false)}>
            Not now
          </button>
          <button
            className="btn primary"
            onClick={() =>
              void call('openExternal', 'https://git-lfs.com/')
            }
          >
            Install Git LFS
          </button>
        </>
      }
    >
      <p>
        This repository's <code>.gitattributes</code> routes files through
        Git LFS, but the <code>git-lfs</code> binary was not found, so the
        smudge/clean filters could not be installed.
      </p>
      <ul>
        <li>
          Install Git LFS from{' '}
          <a
            href="https://git-lfs.com/"
            onClick={e => {
              e.preventDefault()
              void call('openExternal', 'https://git-lfs.com/')
            }}
          >
            git-lfs.com
          </a>{' '}
          (Git for Windows bundles it), then reopen the repository.
        </li>
        <li>
          Until then, LFS-tracked files appear as plain pointers in diffs.
        </li>
      </ul>
    </Dialog>
  )
}

/**
 * GD's ui/untrusted-certificate: git rejected a TLS certificate; accept it
 * for this repository (http.sslVerify=false, local only).
 */
export function CertTrustDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()

  const prompt = state.certPrompt
  if (prompt === null) return null

  return (
    <Dialog
      title="Untrusted certificate"
      width={520}
      onClose={() => store.closeCertPrompt()}
      footer={
        <>
          <button className="btn" onClick={() => store.closeCertPrompt()}>
            Cancel
          </button>
          <button
            className="btn primary"
            onClick={() => void store.trustCertificate()}
          >
            Trust & retry
          </button>
        </>
      }
    >
      <p className="muted">
        Git could not verify the TLS certificate of this repository's remote
        (a self-signed or private-CA certificate, common on enterprise
        servers).
      </p>
      <pre className="hook-failed-output">{prompt.message.slice(0, 1200)}</pre>
      <span className="field-hint">
        Trusting writes <code>http.sslVerify=false</code> for this repository
        only — other repos keep verifying certificates.
      </span>
    </Dialog>
  )
}

/**
 * GD's local-changes-overwritten dialog (uncommitted-changes-strategy):
 * git refused the branch switch; choose stash, discard, or cancel.
 */
export function CheckoutStrategyDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()
  const plan = state.checkoutStrategy

  if (plan === null) return null

  return (
    <Dialog
      title={`Local changes and "${plan.name}"`}
      width={480}
      onClose={() => store.setCheckoutStrategy(null)}
      footer={
        <>
          <button className="btn" onClick={() => store.setCheckoutStrategy(null)}>
            Cancel
          </button>
          <button
            className="btn"
            onClick={() => void store.checkoutDiscardAndSwitch()}
            title="git checkout -f — the tracked local changes are lost"
          >
            Discard &amp; switch
          </button>
          <button
            className="btn primary"
            onClick={() => void store.checkoutStashAndSwitch()}
          >
            Stash &amp; switch
          </button>
        </>
      }
    >
      <p>
        Switching to <strong>{plan.name}</strong> would overwrite local
        changes, so git stopped it.
      </p>
      <ul>
        <li>
          <strong>Stash &amp; switch</strong> keeps the changes in a stash you
          can restore from the Stash queue.
        </li>
        <li>
          <strong>Discard &amp; switch</strong> throws the tracked changes away
          (untracked files stay).
        </li>
      </ul>
      <p className="muted">
        Set a default in Settings → Git: “Uncommitted changes when switching
        branches”.
      </p>
    </Dialog>
  )
}

/**
 * GD's ui/copilot-app/copilot-app-not-found-dialog: the GitHub Copilot app
 * could not be found; offer the marketing page + the settings override.
 */
export function CopilotAppNotFoundDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()

  if (!state.copilotAppNotFound) return null

  return (
    <Dialog
      title="GitHub Copilot wasn't found"
      width={480}
      onClose={() => store.closeCopilotAppNotFound()}
      footer={
        <>
          <button className="btn" onClick={() => store.closeCopilotAppNotFound()}>
            Close
          </button>
          <button
            className="btn primary"
            onClick={() =>
              void call('openExternal', COPILOT_APP_MARKETING_URL)
            }
          >
            Get GitHub Copilot
          </button>
        </>
      }
    >
      <p>
        Aspen could not find the GitHub Copilot app on this machine, so the
        repository could not be opened there.
      </p>
      <ul>
        <li>
          Install it from{' '}
          <a
            href={COPILOT_APP_MARKETING_URL}
            onClick={e => {
              e.preventDefault()
              void call('openExternal', COPILOT_APP_MARKETING_URL)
            }}
          >
            gh.io/app
          </a>
          , or set its executable path in Settings → AI agent → “GitHub Copilot
          app path”.
        </li>
        <li>
          The repository path is passed to the app as{' '}
          <code>copilot open &lt;repository&gt;</code>.
        </li>
      </ul>
    </Dialog>
  )
}