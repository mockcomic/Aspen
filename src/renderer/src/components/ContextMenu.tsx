import type { CSSProperties, JSX, KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

export interface ContextMenuItem {
  readonly label: string
  readonly onSelect?: () => void
  readonly danger?: boolean
  readonly separatorBefore?: boolean
  readonly disabled?: boolean
  readonly title?: string
  readonly accelerator?: string
  readonly separator?: boolean
  readonly heading?: boolean
  readonly children?: ReadonlyArray<ContextMenuItem>
}

export interface ContextMenuState {
  readonly x: number
  readonly y: number
  readonly items: ReadonlyArray<ContextMenuItem>
}

let openMenus = 0

export function contextMenuIsOpen(): boolean {
  return openMenus > 0
}

function estimateListHeight(items: ReadonlyArray<ContextMenuItem>): number {
  let h = 8
  for (const item of items) {
    if (item.separator === true) h += 9
    else if (item.heading === true) h += 21
    else {
      h += 30
      if (item.separatorBefore === true) h += 9
    }
  }
  return h
}

function menuStops(root: HTMLElement): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])')
  ).filter(el => el.getClientRects().length > 0)
}

function menuStyle(
  box: { readonly left: number; readonly top: number; readonly ox: number; readonly oy: number },
  width: number
): CSSProperties {
  return {
    left: box.left,
    top: box.top,
    minWidth: width,
    '--menu-origin-x': `${box.ox}px`,
    '--menu-origin-y': `${box.oy}px`
  } as CSSProperties
}

function clampToViewport(
  point: { readonly x: number; readonly y: number },
  width: number,
  height: number
): { left: number; top: number; ox: number; oy: number } {
  const cap = Math.min(height, Math.floor(window.innerHeight * 0.8))
  const left = Math.max(4, Math.min(point.x, window.innerWidth - width - 4))
  const top = Math.max(4, Math.min(point.y, window.innerHeight - cap - 4))
  return { left, top, ox: point.x - left, oy: point.y - top }
}

function MenuEntry({
  item,
  showSeparator,
  submenuActive,
  onHover,
  onParentClick,
  onRun
}: {
  item: ContextMenuItem
  showSeparator: boolean
  submenuActive: boolean
  onHover?: (item: ContextMenuItem, el: HTMLElement) => void
  onParentClick?: (item: ContextMenuItem, el: HTMLElement) => void
  onRun: () => void
}): JSX.Element {
  if (item.separator === true) {
    return <div className="popover-sep" />
  }
  if (item.heading === true) {
    return (
      <>
        {showSeparator && <div className="popover-sep" />}
        <div className="menu-heading" title={item.title}>
          {item.label}
        </div>
      </>
    )
  }
  const isParent = item.children !== undefined
  return (
    <>
      {showSeparator && <div className="popover-sep" />}
      <button
        role="menuitem"
        data-menu-label={item.label}
        aria-haspopup={isParent ? 'menu' : undefined}
        aria-expanded={isParent ? submenuActive : undefined}
        disabled={item.disabled ?? false}
        title={item.title ?? item.label}
        className={`popover-item${item.danger === true ? ' danger' : ''}${
          isParent ? ' has-submenu' : ''
        }${submenuActive ? ' active' : ''}`}
        onMouseEnter={e => onHover?.(item, e.currentTarget)}
        onClick={e => {
          if (isParent) {
            if (onParentClick !== undefined) {
              onParentClick(item, e.currentTarget)
            } else {
              onHover?.(item, e.currentTarget)
            }
            return
          }
          onRun()
        }}
      >
        <span>{item.label}</span>
        {isParent ? (
          <span className="menu-accel">▸</span>
        ) : (
          item.accelerator !== undefined && (
            <span className="menu-accel">{item.accelerator}</span>
          )
        )}
      </button>
    </>
  )
}

export function ContextMenu({
  menu,
  onClose
}: {
  menu: ContextMenuState
  onClose: () => void
}): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const submenuRef = useRef<HTMLDivElement>(null)
  const pendingFlyoutFocus = useRef(false)
  const [openSubmenu, setOpenSubmenu] = useState<string | null>(null)
  const [submenuPos, setSubmenuPos] = useState<{
    left: number
    top: number
    ox: number
    oy: number
  } | null>(null)
  const closeTimer = useRef<number | null>(null)

  useEffect(() => {
    openMenus += 1
    return () => {
      openMenus -= 1
    }
  }, [])

  useLayoutEffect(() => {
    const el = ref.current
    if (el === null) return
    const opener =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    el.focus({ preventScroll: true })
    return () => {
      if (opener === null || !opener.isConnected) return
      const active = document.activeElement
      if (active === el || active === document.body || (active instanceof HTMLElement && el.contains(active))) {
        opener.focus({ preventScroll: true })
      }
    }
  }, [])

  useEffect(() => {
    if (pendingFlyoutFocus.current !== true) return
    pendingFlyoutFocus.current = false
    if (submenuRef.current === null) return
    menuStops(submenuRef.current)[0]?.focus({ preventScroll: true })
  }, [openSubmenu])

  const cancelSubmenuClose = (): void => {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
  }

  useEffect(() => cancelSubmenuClose, [])

  const scheduleSubmenuClose = (): void => {
    cancelSubmenuClose()
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null
      setOpenSubmenu(null)
    }, 250)
  }

  useEffect(() => {
    const closeOnClick = (e: MouseEvent): void => {
      if (ref.current !== null && !ref.current.contains(e.target as Node)) onClose()
    }
    const closeOnKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('mousedown', closeOnClick)
    document.addEventListener('keydown', closeOnKey)
    return () => {
      document.removeEventListener('mousedown', closeOnClick)
      document.removeEventListener('keydown', closeOnKey)
    }
  }, [onClose])

  const width = 240
  const [box, setBox] = useState({ left: menu.x, top: menu.y, ox: 0, oy: 0 })

  useLayoutEffect(() => {
    const el = ref.current
    if (el === null) return
    const next = clampToViewport(menu, el.offsetWidth, el.offsetHeight)
    setBox(prev =>
      prev.left === next.left &&
      prev.top === next.top &&
      prev.ox === next.ox &&
      prev.oy === next.oy
        ? prev
        : next
    )
  }, [menu.x, menu.y, menu.items.length])

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    const el = ref.current
    if (el === null) return
    const active = document.activeElement
    const inFlyout =
      submenuRef.current !== null &&
      active instanceof HTMLElement &&
      submenuRef.current.contains(active)

    if (e.key === 'Escape') {
      if (openSubmenu !== null) {
        e.preventDefault()
        e.stopPropagation()
        cancelSubmenuClose()
        const parentLabel = openSubmenu
        setOpenSubmenu(null)
        for (const stop of menuStops(el)) {
          if (stop.dataset.menuLabel === parentLabel) {
            stop.focus()
            break
          }
        }
      }
      return
    }

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
      const list =
        active instanceof HTMLElement
          ? (active.closest('[role="menu"]') as HTMLElement | null) ?? el
          : el
      const stops = menuStops(list)
      if (stops.length === 0) return
      e.preventDefault()
      const at = active instanceof HTMLElement ? stops.indexOf(active) : -1
      let next: number
      if (e.key === 'Home') next = 0
      else if (e.key === 'End') next = stops.length - 1
      else if (at < 0) next = e.key === 'ArrowDown' ? 0 : stops.length - 1
      else next = (at + (e.key === 'ArrowDown' ? 1 : -1) + stops.length) % stops.length
      stops[next].focus()
      return
    }

    if (e.key === 'ArrowRight' && !inFlyout && active instanceof HTMLElement) {
      if (active.dataset.menuLabel === undefined) return
      const item = menu.items.find(i => i.label === active.dataset.menuLabel)
      if (item?.children === undefined) return
      e.preventDefault()
      openSubmenuFor(item, active)
      if (openSubmenu !== item.label) pendingFlyoutFocus.current = true
      return
    }

    if (e.key === 'ArrowLeft' && inFlyout && openSubmenu !== null) {
      e.preventDefault()
      cancelSubmenuClose()
      const parentLabel = openSubmenu
      setOpenSubmenu(null)
      for (const stop of menuStops(el)) {
        if (stop.dataset.menuLabel === parentLabel) {
          stop.focus()
          break
        }
      }
    }
  }

  const openSubmenuFor = (item: ContextMenuItem, el: HTMLElement): void => {
    const children = item.children ?? []
    const parent = el.getBoundingClientRect()
    const gap = 2
    let left = parent.right + gap
    if (left + width > window.innerWidth - 4) {
      left = Math.max(4, parent.left - width - gap)
    }
    const top = Math.max(
      4,
      Math.min(parent.top - 4, window.innerHeight - estimateListHeight(children) - 4)
    )
    cancelSubmenuClose()
    setSubmenuPos({ left, top, ox: parent.left - left, oy: parent.top - 4 - top })
    setOpenSubmenu(item.label)
  }

  const handleHover = (item: ContextMenuItem, el: HTMLElement): void => {
    if (item.children !== undefined) {
      openSubmenuFor(item, el)
    } else {
      scheduleSubmenuClose()
    }
  }

  const handleParentClick = (item: ContextMenuItem, el: HTMLElement): void => {
    if (openSubmenu === item.label) {
      cancelSubmenuClose()
      setOpenSubmenu(null)
    } else {
      openSubmenuFor(item, el)
    }
  }

  const submenu =
    openSubmenu === null
      ? null
      : menu.items.find(i => i.label === openSubmenu && i.children !== undefined)

  const separatorFor = (item: ContextMenuItem, i: number): boolean =>
    item.separator === true || (item.separatorBefore === true && i > 0)

  return (
    <div
      className="context-menu"
      ref={ref}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      style={menuStyle(box, width)}
      role="menu"
    >
      {menu.items.map((item, i) => (
        <MenuEntry
          key={`${item.label}#${i}`}
          item={item}
          showSeparator={separatorFor(item, i)}
          submenuActive={openSubmenu === item.label}
          onHover={handleHover}
          onParentClick={handleParentClick}
          onRun={() => {
            onClose()
            item.onSelect?.()
          }}
        />
      ))}

      {submenu !== undefined && submenu !== null && submenuPos !== null && (
        <div
          className="context-menu context-submenu"
          ref={submenuRef}
          role="menu"
          style={menuStyle(submenuPos, width)}
          onMouseEnter={cancelSubmenuClose}
        >
          {submenu.children?.map((child, i) => (
            <MenuEntry
              key={`${child.label}#${i}`}
              item={child}
              showSeparator={separatorFor(child, i)}
              submenuActive={false}
              onRun={() => {
                onClose()
                child.onSelect?.()
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export function menuStateFromEvent(
  e: { clientX: number; clientY: number },
  items: ReadonlyArray<ContextMenuItem>
): ContextMenuState {
  return { x: e.clientX, y: e.clientY, items }
}
