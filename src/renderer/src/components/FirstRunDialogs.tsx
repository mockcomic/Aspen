import type { JSX } from 'react'
import { useStore, useStoreState } from '../store'
import { Dialog } from './Dialog'

/**
 * GD's ui/terms-and-conditions: shown once before the first real use.
 * Accept (or "Not now") marks the first run as seen.
 */
export function TermsDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()

  if (state.firstRun === null) return null

  return (
    <Dialog
      title="Terms and conditions"
      width={520}
      onClose={() => void store.acceptTerms()}
      footer={
        <>
          <button className="btn" onClick={() => void store.acceptTerms()}>
            Not now
          </button>
          <button
            className="btn primary"
            onClick={() => void store.acceptTerms()}
          >
            Accept
          </button>
        </>
      }
    >
      <p>
        Welcome to Aspen. A few ground rules, then you are done:
      </p>
      <ul>
        <li>
          Your repositories, accounts and settings stay on this machine.
          Provider tokens are encrypted with the OS keychain where one is
          available.
        </li>
        <li>
          Aspen only talks to the git hosts and AI endpoints you configure —
          nothing is phoned home.
        </li>
        <li>
          Aspen is provided “as is”, without warranty of any kind. Git
          operations touch your working tree; commit often and push what you
          trust.
        </li>
      </ul>
    </Dialog>
  )
}

/**
 * GD's ui/thank-you: shown once, when the first repository lands in Aspen.
 */
export function ThankYouDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()

  if (!state.thankYouOpen) return null

  const repo =
    state.repositories.length === 1 ? state.repositories[0]?.name : null

  return (
    <Dialog
      title="Thanks for adding your first repository"
      width={480}
      onClose={() => void store.acceptThankYou()}
      footer={
        <button
          className="btn primary"
          onClick={() => void store.acceptThankYou()}
        >
          Let's go
        </button>
      }
    >
      <p>
        {repo !== null
          ? `“${repo}” is ready. `
          : 'Your first repository is ready. '}
        Aspen keeps every commit, branch and stash on this machine — the
        remote is only ever one click away.
      </p>
      <ul>
        <li>Stage what belongs to one commit, then ✨ Generate a message.</li>
        <li>
          Conflicted files? The ⚡ button on the Changes tab explains each
          conflict; the AI agent can propose a resolution.
        </li>
        <li>
          Push, then Create Pull Request — Aspen opens the compare page with
          your branch preselected.
        </li>
      </ul>
      <p className="muted">
        You can dismiss this once; it will not appear again.
      </p>
    </Dialog>
  )
}

const ACKNOWLEDGEMENTS: ReadonlyArray<{
  name: string
  license: string
  note?: string
}> = [
  { name: 'Electron', license: 'MIT' },
  { name: 'React', license: 'MIT' },
  { name: 'Vite / electron-vite', license: 'MIT' },
  { name: 'TypeScript', license: 'Apache-2.0' },
  { name: 'xterm.js', license: 'MIT' },
  { name: 'Three.js', license: 'MIT' },
  { name: 'Prism.js', license: 'MIT' },
  { name: 'Vitest', license: 'MIT' },
  {
    name: 'Git',
    license: 'GPL-2.0',
    note: 'Uses the Git installation on your system'
  },
  {
    name: 'GitHub Desktop 3.7.2',
    license: 'MIT',
    note: 'Feature-parity reference for Aspen (github.com/desktop/desktop)'
  }
]

/** GD's ui/acknowledgements + static/licenses.json. */
export function AcknowledgementsDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()

  if (!state.ackOpen) return null

  return (
    <Dialog
      title="Acknowledgements"
      width={520}
      onClose={() => store.setAckOpen(false)}
      footer={
        <button className="btn" onClick={() => store.setAckOpen(false)}>
          Close
        </button>
      }
    >
      <p className="muted">
        Aspen stands on these open-source projects (and one very thorough
        desktop Git client):
      </p>
      <div className="ack-list">
        {ACKNOWLEDGEMENTS.map(entry => (
          <div className="ack-row" key={entry.name}>
            <span className="ack-name">{entry.name}</span>
            <span className="badge">{entry.license}</span>
            {entry.note !== undefined && (
              <span className="ack-note muted">{entry.note}</span>
            )}
          </div>
        ))}
      </div>
    </Dialog>
  )
}