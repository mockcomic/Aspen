import { useState, type JSX } from 'react'
import { call } from '../api'
import { COPILOT_APP_MARKETING_URL } from '../../../shared/copilot-app'
import { useStore, useStoreState } from '../store'
import { Dialog, Field } from './Dialog'

export function GitMissingDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()

  if (!state.gitMissing) return null

  return (
    <Dialog
      title="Git wasn't found"
      width={480}
      onClose={() => store.dismissGitMissing()}
      footer={
        <>
          <button className="btn" onClick={() => store.dismissGitMissing()}>
            Close
          </button>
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

export function CheckoutStrategyDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()
  const plan = state.checkoutStrategy

  if (plan === null) return null

  const refused = plan.refused
  const currentBranch = state.status?.branch ?? 'the current branch'

  return (
    <Dialog
      title={
        refused
          ? `Local changes and "${plan.name}"`
          : `Uncommitted changes and "${plan.name}"`
      }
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
          {refused ? (
            <button
              className="btn primary"
              onClick={() => void store.checkoutStashAndSwitch()}
            >
              Stash &amp; switch
            </button>
          ) : (
            <>
              <button
                className="btn"
                onClick={() => void store.checkoutStashAndSwitch()}
              >
                Stash &amp; switch
              </button>
              <button
                className="btn primary"
                onClick={() => void store.checkoutCarryAndSwitch()}
                title="Switch anyway — the uncommitted changes move to the new branch with you"
              >
                Carry over
              </button>
            </>
          )}
        </>
      }
    >
      {refused ? (
        <p>
          Switching to <strong>{plan.name}</strong> would overwrite local
          changes, so git stopped it.
        </p>
      ) : (
        <p>
          <strong>{currentBranch}</strong> has{' '}
          {plan.fileCount === 1
            ? 'one uncommitted file'
            : `${plan.fileCount} uncommitted files`}
          . Switching to <strong>{plan.name}</strong> carries them along
          unless you choose otherwise.
        </p>
      )}
      <ul>
        {!refused && (
          <li>
            <strong>Carry over</strong> keeps the changes with you on{' '}
            <strong>{plan.name}</strong>.
          </li>
        )}
        <li>
          <strong>Stash &amp; switch</strong> leaves them on{' '}
          <strong>{currentBranch}</strong> in a stash you can restore from
          the Stash queue.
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

export function StashApplyBlockedDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()
  const blocked = state.stashApplyBlocked

  if (blocked === null || blocked.failure.kind === 'merge-conflict') {
    return null
  }

  const { failure, verb, label } = blocked
  const busy = state.busy !== null
  const paths = failure.paths
  const close = (): void => store.setStashApplyBlocked(null)
  const raw = <pre className="hook-failed-output">{failure.message}</pre>

  if (failure.kind === 'index-conflict') {
    return (
      <Dialog
        title={`Can't restore ${label}`}
        width={480}
        onClose={close}
        footer={
          <>
            <button className="btn" onClick={close}>
              Cancel
            </button>
            <button
              className="btn"
              onClick={() => store.viewBlockedStashChanges()}
            >
              View stash changes
            </button>
            <button
              className="btn primary"
              disabled={busy}
              onClick={() => void store.resolveStashBlocked('without-index')}
              title="git stash apply/pop without --index — the staged state is not rebuilt"
            >
              Apply without staging
            </button>
          </>
        }
      >
        <p>
          git couldn't rebuild the staged state from <strong>{label}</strong>
          {paths.length > 0
            ? ` — ${paths.join(', ')} already ${
                paths.length === 1 ? 'exists' : 'exist'
              } in your index.`
            : '.'}
        </p>
        <ul>
          <li>
            <strong>Apply without staging</strong> merges the stash's changes
            into your working tree without restoring its staged state. If both
            sides added the same file, git marks it conflicted and you can
            resolve it in the Changes view.
          </li>
          <li>
            The stash entry is kept: a clean apply{' '}
            {verb === 'pop' ? 'removes it' : 'leaves it in the stash list'}; a
            conflict keeps it either way.
          </li>
        </ul>
        {raw}
      </Dialog>
    )
  }

  if (failure.kind === 'untracked-collision') {
    return (
      <Dialog
        title={`Can't restore ${label}`}
        width={480}
        onClose={close}
        footer={
          <>
            <button className="btn" onClick={close}>
              Cancel
            </button>
            <button
              className="btn"
              onClick={() => store.viewBlockedStashChanges()}
            >
              View stash changes
            </button>
            <button
              className="btn"
              disabled={busy}
              onClick={() => void store.resolveStashBlocked('discard-local')}
              title="Deletes your local copies — only the stash's versions remain"
            >
              Discard mine &amp; apply
            </button>
            <button
              className="btn primary"
              disabled={busy}
              onClick={() => void store.resolveStashBlocked('set-aside')}
            >
              Move mine aside &amp; apply
            </button>
          </>
        }
      >
        <p>
          <strong>{label}</strong> holds{' '}
          {paths.length > 1
            ? `${paths.length} files`
            : 'a copy of a file'}{' '}
          that {paths.length > 1 ? 'already exist' : 'already exists'} in your
          working tree, so git stopped before restoring the stash.
        </p>
        {paths.length > 0 && (
          <ul>
            {paths.map(path => (
              <li key={path}>
                <code>{path}</code>
              </li>
            ))}
          </ul>
        )}
        <ul>
          <li>
            <strong>Move mine aside &amp; apply</strong> renames your local
            copies to <code>&lt;name&gt;.stash-backup</code> and restores the
            stash's versions — both survive.
          </li>
          <li>
            <strong>Discard mine &amp; apply</strong> deletes your local
            copies first; only the stash's versions remain.
          </li>
        </ul>
        {raw}
      </Dialog>
    )
  }

  return (
    <Dialog
      title={`Can't restore ${label}`}
      width={480}
      onClose={close}
      footer={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button
            className="btn"
            onClick={() => store.viewBlockedStashChanges()}
          >
            View stash changes
          </button>
          <button
            className="btn primary"
            disabled={busy}
            onClick={() => void store.resolveStashBlocked('retry')}
          >
            Retry
          </button>
        </>
      }
    >
      <p>
        git applied part of <strong>{label}</strong> and then stopped: your
        local changes
        {paths.length > 0 ? ` to ${paths.join(', ')}` : ''} would be
        overwritten by the rest of the stash.
      </p>
      <ul>
        <li>
          Commit or discard those partial changes first — the stash entry is
          still in the stash list.
        </li>
        <li>
          <strong>Retry</strong> restores the stash again once the working
          tree is clear.
        </li>
      </ul>
      {raw}
    </Dialog>
  )
}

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