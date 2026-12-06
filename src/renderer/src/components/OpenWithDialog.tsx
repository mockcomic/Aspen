import type { JSX } from 'react'
import { useStore, useStoreState } from '../store'
import { Dialog } from './Dialog'

/**
 * "Open With…" — the detected external apps picker (GitHub Desktop's
 * open-with-external-editor flow).
 */
export function OpenWithDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()

  if (!state.openWithOpen) return null

  return (
    <Dialog
      title="Open with…"
      onClose={() => store.setOpenWithOpen(false)}
      width={420}
      footer={
        <button className="btn" onClick={() => store.setOpenWithOpen(false)}>
          Close
        </button>
      }
    >
      <div className="dialog-branch-list">
        {state.externalApps.length === 0 && (
          <div className="popover-empty">
            No external editors or tools were detected on this machine
          </div>
        )}
        {state.externalApps.map(app => (
          <div className="popover-item" key={app.id}>
            <span className="branch-line">
              <span className="branch-name">{app.label}</span>
              <span className="badge">{app.kind}</span>
            </span>
            <button
              className="mini"
              title={`Open the repository folder in ${app.label}`}
              onClick={() => {
                store.setOpenWithOpen(false)
                void store.openInApp(app.id)
              }}
            >
              Open
            </button>
          </div>
        ))}
      </div>
      <span className="field-hint">
        Detected editors and tools. "Open in external editor" (Ctrl+Shift+A)
        uses the first entry.
      </span>
    </Dialog>
  )
}