import type { CSSProperties, JSX, KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  SUBMENU_GAP,
  clampToViewport,
  placeSubmenu,
  type SubmenuAnchor
} from '../menu-placement'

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

const MENU_MIN_WIDTH = 240

function estimateHeight(items: ReadonlyArray<ContextMenuItem>): number {
  let height = 10
  items.forEach((item, i) => {
    if (item.separator === true) {
      height += 9
      return
    }
    if (item.separatorBefore === true && i > 0) height += 9
    height += item.heading === true ? 22 : 31
  })
  return height
}

function menuStops(root: HTMLElement): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])')
  ).filter(el => el.getClientRects().length > 0)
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
  const [submenuAnchor, setSubmenuAnchor] = useState<SubmenuAnchor | null>(null)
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

  const place = (): void => {
    const el = ref.current
    if (el !== null) {
      const left = clampToViewport(menu.x, el.offsetWidth, window.innerWidth)
      const top = clampToViewport(menu.y, el.offsetHeight, window.innerHeight)
      el.style.left = `${left}px`
      el.style.top = `${top}px`
      el.style.setProperty('--menu-origin-x', `${menu.x - left}px`)
      el.style.setProperty('--menu-origin-y', `${menu.y - top}px`)
    }
    const sub = submenuRef.current
    if (sub !== null && submenuAnchor !== null) {
      const placement = placeSubmenu(
        submenuAnchor,
        { width: sub.offsetWidth, height: sub.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight }
      )
      sub.style.left = `${placement.left}px`
      sub.style.top = `${placement.top}px`
      sub.style.transformOrigin = placement.flipped ? 'top right' : 'top left'
    }
  }

  useLayoutEffect(place)

  useEffect(() => {
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  })

  useEffect(() => {
    const closeOnClick = (e: MouseEvent): void => {
      const t = e.target as Node
      const inside =
        (ref.current !== null && ref.current.contains(t)) ||
        (submenuRef.current !== null && submenuRef.current.contains(t))
      if (!inside) onClose()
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
    const parent = el.getBoundingClientRect()
    cancelSubmenuClose()
    setSubmenuAnchor({ left: parent.left, top: parent.top, right: parent.right })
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

  const menuLeft = clampToViewport(menu.x, MENU_MIN_WIDTH, window.innerWidth)
  const menuTop = clampToViewport(menu.y, estimateHeight(menu.items), window.innerHeight)

  return createPortal(
    <>
      <div
        className="context-menu"
        ref={ref}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        style={
          {
            left: menuLeft,
            top: menuTop,
            minWidth: MENU_MIN_WIDTH,
            '--menu-origin-x': `${menu.x - menuLeft}px`,
            '--menu-origin-y': `${menu.y - menuTop}px`
          } as CSSProperties
        }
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
      </div>

      {submenu !== undefined && submenu !== null && submenuAnchor !== null && (
        <div
          className="context-menu context-submenu"
          ref={submenuRef}
          role="menu"
          style={{
            left: submenuAnchor.right + SUBMENU_GAP,
            top: clampToViewport(
              submenuAnchor.top - 4,
              estimateHeight(submenu.children ?? []),
              window.innerHeight
            ),
            minWidth: MENU_MIN_WIDTH
          }}
          onMouseEnter={cancelSubmenuClose}
          tabIndex={-1}
          onKeyDown={onKeyDown}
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
    </>,
    document.body
  )
}

export function menuStateFromEvent(
  e: { clientX: number; clientY: number },
  items: ReadonlyArray<ContextMenuItem>
): ContextMenuState {
  return { x: e.clientX, y: e.clientY, items }
}
