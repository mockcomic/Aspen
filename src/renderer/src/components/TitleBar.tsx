import type { JSX } from 'react'
import { useEffect, useState } from 'react'
import { call } from '../api'
import { useStoreState } from '../store'
import { hostLabelOf, withHostLabel } from '../host-label'
import { ContextMenu, type ContextMenuItem, type ContextMenuState } from './ContextMenu'
import type { MenuBarSpec, MenuEntrySpec } from '../../../shared/ipc'
import logoUrl from '../../../../resources/aspen-icon.svg'

function toMenuItems(
  entries: ReadonlyArray<MenuEntrySpec>,
  host: string
): ContextMenuItem[] {
  const out: ContextMenuItem[] = []
  let pendingSeparator = false
  for (const entry of entries) {
    if (entry.separator === true) {
      if (out.length > 0) pendingSeparator = true
      continue
    }
    out.push({
      label: withHostLabel(entry.label ?? '', host),
      accelerator: entry.accelerator,
      separatorBefore: pendingSeparator,
      onSelect: () => {
        if (entry.action !== undefined) {
          void call('triggerMenuAction', entry.action).catch(() => undefined)
        } else if (entry.role !== undefined) {
          void call('runMenuRole', entry.role).catch(() => undefined)
        }
      }
    })
    pendingSeparator = false
  }
  return out
}

interface OpenMenu {
  readonly label: string
  readonly state: ContextMenuState
}

export function TitleBar(): JSX.Element {
  const state = useStoreState()
  const host = hostLabelOf(state.webHostLabel)
  const [menus, setMenus] = useState<ReadonlyArray<MenuBarSpec>>([])
  const [open, setOpen] = useState<OpenMenu | null>(null)

  useEffect(() => {
    let alive = true
    call('getMenuBar')
      .then(next => {
        if (alive) setMenus(next)
      })
      .catch(() => {
      })
    return () => {
      alive = false
    }
  }, [])

  const openAt = (label: string, target: HTMLElement): void => {
    const rect = target.getBoundingClientRect()
    setOpen({ label, state: { x: rect.left, y: rect.bottom + 2, items: [] } })
  }

  const openMenu = menus.find(menu => menu.label === (open?.label ?? ''))
  const visible: OpenMenu | null =
    open !== null && openMenu !== undefined
      ? {
          label: open.label,
          state: { ...open.state, items: toMenuItems(openMenu.items, host) }
        }
      : null

  return (
    <div className="titlebar">
      <img className="titlebar-logo" src={logoUrl} alt="" draggable={false} />
      <span className="titlebar-label">Aspen</span>
      {menus.length > 0 && (
        <div
          className="titlebar-menu"
          role="menubar"
          onKeyDown={event => {
            const items = [
              ...event.currentTarget.querySelectorAll<HTMLButtonElement>('.titlebar-item')
            ]
            const at = items.indexOf(document.activeElement as HTMLButtonElement)
            if (event.key === 'ArrowDown' && at !== -1) {
              event.preventDefault()
              items[at].click()
              return
            }
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
            if (at === -1) return
            event.preventDefault()
            const next = items[(at + (event.key === 'ArrowRight' ? 1 : items.length - 1)) % items.length]
            const label = next.dataset.menuLabel ?? next.textContent ?? ''
            if (open === null) next.focus()
            else openAt(label, next)
          }}
        >
          {menus.map(menu => (
            <button
              key={menu.label}
              type="button"
              role="menuitem"
              className="titlebar-item"
              data-menu-label={menu.label}
              aria-haspopup="true"
              aria-expanded={open?.label === menu.label}
              onClick={event => {
                if (open?.label === menu.label) setOpen(null)
                else openAt(menu.label, event.currentTarget)
              }}
              onMouseEnter={event => {
                if (open !== null && open.label !== menu.label) {
                  openAt(menu.label, event.currentTarget)
                }
              }}
            >
              {menu.label}
            </button>
          ))}
        </div>
      )}
      {visible !== null && (
        <ContextMenu menu={visible.state} onClose={() => setOpen(null)} />
      )}
    </div>
  )
}
