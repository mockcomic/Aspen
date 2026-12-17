import { useEffect, useState, type JSX } from 'react'
import { formatAccelerator } from '../../../shared/accelerators'
import type { MenuBarSpec } from '../../../shared/ipc'
import { call } from '../api'
import { useStore, useStoreState } from '../store'
import { hostLabelOf, withHostLabel } from '../host-label'
import { Dialog } from './Dialog'

export function ShortcutsDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()
  const [menus, setMenus] = useState<ReadonlyArray<MenuBarSpec>>([])

  useEffect(() => {
    if (!state.shortcutsOpen) return
    call('getMenuBar')
      .then(setMenus)
      .catch(() => undefined)
  }, [state.shortcutsOpen])

  if (!state.shortcutsOpen) return null

  return (
    <Dialog
      title="Keyboard shortcuts"
      onClose={() => store.setShortcutsOpen(false)}
      width={620}
      footer={
        <button className="btn" onClick={() => store.setShortcutsOpen(false)}>
          Close
        </button>
      }
    >
      <div className="shortcuts-grid">
        {menus.map(menu => {
          const rows = menu.items.filter(item => item.accelerator !== undefined)
          if (rows.length === 0) return null
          return (
            <section key={menu.label}>
              <h3>{menu.label}</h3>
              {rows.map((item, i) => (
                <div className="shortcut-row" key={`${menu.label}-${i}`}>
                  <span>
                    {withHostLabel(item.label ?? '', hostLabelOf(state.webHostLabel))}
                  </span>
                  <kbd>
                    {item.accelerator === undefined
                      ? ''
                      : formatAccelerator(item.accelerator, window.aspen.platform)}
                  </kbd>
                </div>
              ))}
            </section>
          )
        })}
      </div>
    </Dialog>
  )
}