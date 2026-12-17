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

/** The menu and its submenu panel share this minimum face. */
const MENU_MIN_WIDTH = 240

/**
 * First-pass height for the viewport clamp, before the menu is measured:
 * 31px action rows (7px padding top and bottom plus the 13px text line),
 * 9px separators (the 1px line plus its 4px margins), 22px headings, plus
 * the box's own 4px padding and 1px border. The layout effect replaces it
 * with the measured box before the first paint; this only keeps the very
 * first frame sane — wrapped labels and long paths make the real box taller
 * than any row count can know.
 */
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

/**
 * Lightweight right-click menu (GitHub Desktop's context menu for files and
 * commits). Reuses the popover styling and closes on outside click/Escape.
 * Items with `children` open a single-level side panel.
 *
 * Both surfaces are pinned inside the viewport from their measured boxes —
 * the row-count estimate misses separators, headings, wrapped labels and the
 * menu's real width, and a menu right-clicked near a window edge used to run
 * off it with its last rows cut away.
 *
 * Both ride a portal on `<body>`, so the menu always competes in the root
 * stacking context at the top of the app's z-order — above every panel,
 * dialog, and toast — wherever it is mounted. Mounted inside a dialog it
 * would otherwise inherit the panel's transform flag (the filled entry
 * animation never releases it): a containing block that offsets the fixed
 * menu and paints the whole thing inside the dialog's layer.
 *
 * The submenu rides as a sibling of the menu rather than a child, so neither
 * fixed surface sits inside the other's scrollable box — a fixed element
 * nested in a scroll container picks up stale hit regions.
 *
 * The menu also owns the keyboard: focus lands on it when it opens, arrows
 * walk the rows, Right/Left move between a parent row and its flyout, and
 * Escape closes the flyout before it closes the menu.
 */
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
  /** The parent row's rect while a submenu is open; the panel is placed from it. */
  const [submenuAnchor, setSubmenuAnchor] = useState<SubmenuAnchor | null>(null)
  /** Pending submenu close; cancelled when the pointer reaches the panel. */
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

  /**
   * Pin every floated surface inside the viewport from its measured box.
   * Runs after every render, before paint, and again on window resize, so
   * the corrected position — never the first-pass estimate — is what reaches
   * the screen, and a window resized under an open menu stays honest.
   */
  const place = (): void => {
    const el = ref.current
    if (el !== null) {
      const left = clampToViewport(menu.x, el.offsetWidth, window.innerWidth)
      const top = clampToViewport(menu.y, el.offsetHeight, window.innerHeight)
      el.style.left = `${left}px`
      el.style.top = `${top}px`
      // The entrance animation grows from the point the menu was opened at.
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
      // The entrance animation grows from the attached edge: the row side
      // when the panel had to flip left of its parent.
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
      // The submenu is a sibling of the menu (see the portal below), so an
      // inside click has to test both surfaces.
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

      {/* Sibling, not child: the menu scrolls its own box when it is taller
          than 80vh, and a fixed element nested inside a scroll container
          picks up stale hit regions — the flyout painted but unclickable and
          covered by whatever panel overlapped it. Both surfaces stay direct
          portal children of <body>. */}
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

/** Returns a context-menu state from a mouse event; the layout pass pins it. */
export function menuStateFromEvent(
  e: { clientX: number; clientY: number },
  items: ReadonlyArray<ContextMenuItem>
): ContextMenuState {
  return { x: e.clientX, y: e.clientY, items }
}
