import type { JSX } from 'react'
import { useStore, useStoreState } from '../store'
import { Dialog } from './Dialog'

const FLAG_LABEL: Record<string, string> = {
  ok: 'ok',
  uninitialized: 'not initialized',
  updated: 'updated sha',
  conflicted: 'conflict'
}

/**
 * Repository ▸ Submodules… — `git submodule status --recursive` with an
 * explicit update action (GD's lib/git/submodule.ts).
 */
export function SubmodulesDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()

  if (!state.submodulesOpen) return null

  return (
    <Dialog
      title="Submodules"
      width={620}
      onClose={() => store.setSubmodulesOpen(false)}
      footer={
        <>
          <button
            className="btn"
            disabled={state.busy === 'submodules'}
            onClick={() => void store.updateSubmodulesNow()}
          >
            {state.busy === 'submodules'
              ? 'Updating…'
              : 'Update --init --recursive'}
          </button>
          <button className="btn" onClick={() => store.setSubmodulesOpen(false)}>
            Close
          </button>
        </>
      }
    >
      {state.submodulesLoading && (
        <div className="sidebar-message">Loading submodules…</div>
      )}
      {!state.submodulesLoading && state.submodules.length === 0 && (
        <div className="sidebar-message">
          This repository has no submodules.
        </div>
      )}
      {!state.submodulesLoading && state.submodules.length > 0 && (
        <div className="submodule-list">
          {state.submodules.map(entry => (
            <div className="submodule-row" key={entry.path}>
              <code className="submodule-sha">{entry.sha.slice(0, 7)}</code>
              <span className="submodule-path">{entry.path}</span>
              <span className="badge">{FLAG_LABEL[entry.flag] ?? entry.flag}</span>
              {entry.describe !== null && (
                <span className="submodule-describe muted">{entry.describe}</span>
              )}
            </div>
          ))}
        </div>
      )}
    </Dialog>
  )
}