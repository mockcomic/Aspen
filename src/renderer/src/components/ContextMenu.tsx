import type { CSSProperties, JSX, KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

export interface ContextMenuItem {
  readonly label: string
  /** Omitted for submenu parents (`children` present instead). */
  readonly onSelect?: () => void
  readonly danger?: boolean
  readonly separatorBefore?: boolean
  readonly disabled?: boolean
  readonly title?: string
  /** Right-aligned shortcut hint (title-band menus; see styles.css). */
  readonly accelerator?: string
  /** Renders as a separator line only (label unused). */
  readonly separator?: boolean
  /** Group heading: rendered as a muted, non-clickable label. */
  readonly heading?: boolean
  /** One level of nesting: opened on hover/click as a side panel. */
  readonly children?: ReadonlyArray<ContextMenuItem>
}

export interface ContextMenuState {
  readonly x: number
  readonly y: number
  readonly items: ReadonlyArray<ContextMenuItem>
}

/**
 * Escape belongs to the menu while one is on screen: dialogs consult this
 * instead of closing underneath it.
 */
let openMenus = 0

export function contextMenuIsOpen(): boolean {
  return openMenus > 0
}

/**
 * Approximate rendered height of a menu list, used only to place a *submenu*
 * (the menu itself is measured — see `clampToViewport`). The parts come from
 * styles.css: a ~30px row, a 1px separator with 4px of margin either side, a
 * ~21px group heading, plus the panel's 4px padding on both edges. Rows that
 * carry a second line (a repo path, an inline action) are taller than the
 * estimate, which is why the flyout is additionally capped at 80vh and made
 * scrollable rather than trusted to fit.
 */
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

/** The actionable stops of one menu list, in DOM order. */
function menuStops(root: HTMLElement): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])')
  ).filter(el => el.getClientRects().length > 0)
}

/**
 * Panel placement plus the two custom properties its entrance animation reads.
 * `ox`/`oy` are where the summoning point sits inside the placed panel: a menu
 * clamped away from the cursor still has to arrive at the cursor.
 */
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

/**
 * Place a menu at its summoning point without letting it leave the viewport.
 * The measured size is used, so a menu of separators and headings sits where
 * the cursor was rather than where a row-count guess says it should; the two
 * offsets are the distance the clamp moved the panel, which is where inside it
 * the pointer was — and therefore where the entrance grows from.
 */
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

/** One entry: separator line, muted heading, or an actionable item button. */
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
  /** Called for every row hover; the owner opens/closes submenus. */
  onHover?: (item: ContextMenuItem, el: HTMLElement) => void
  /** Click on a submenu parent; the owner decides open vs. toggle-close. */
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
 */
export function ContextMenu({
  menu,
  onClose
}: {
  menu: ContextMenuState
  onClose: () => void
}): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  /** The open flyout, when there is one — the keyboard walk targets it. */
  const submenuRef = useRef<HTMLDivElement>(null)
  /** Set when the keyboard opens a flyout; flushed once it renders. */
  const pendingFlyoutFocus = useRef(false)
  const [openSubmenu, setOpenSubmenu] = useState<string | null>(null)
  const [submenuPos, setSubmenuPos] = useState<{
    left: number
    top: number
    ox: number
    oy: number
  } | null>(null)
  /** Pending submenu close; cancelled when the pointer reaches the panel. */
  const closeTimer = useRef<number | null>(null)

  useEffect(() => {
    openMenus += 1
    return () => {
      openMenus -= 1
    }
  }, [])

  /**
   * The panel itself takes the keyboard on open, and hands it back on the way
   * out. Not the first item: a menu summoned by right-click should not light up
   * a row the pointer is nowhere near, and the first arrow press still lands
   * there. Focus returns only if the menu was holding it — a click elsewhere
   * already chose where the keyboard goes next.
   */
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

  /** A flyout opened from the keyboard receives the keyboard. */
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

  // Unmount (menu closed, item clicked) must not leave a close pending.
  useEffect(() => cancelSubmenuClose, [])

  /**
   * Hover-intent: the panel closes only after the pointer has lingered on a
   * sibling row. Without the grace period, moving diagonally from the parent
   * crosses an adjacent row and the flyout dies before the cursor reaches it.
   */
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

  // Keep the menu inside the viewport.
  const width = 240
  /**
   * The placed box, plus the summoning point's offset inside it. The first
   * render puts the panel exactly where it was asked for; the layout effect
   * below corrects it before the browser paints, using the panel's real size
   * — a height guessed from the row count pushed every menu with separators,
   * headings or two-line rows further up than it needed to go.
   */
  const [box, setBox] = useState({ left: menu.x, top: menu.y, ox: 0, oy: 0 })

  useLayoutEffect(() => {
    const el = ref.current
    if (el === null) return
    // offsetWidth/Height, not getBoundingClientRect: the entrance animation has
    // the panel mid-scale, and a scaled rect is not the box being placed.
    const next = clampToViewport(menu, el.offsetWidth, el.offsetHeight)
    setBox(prev =>
      prev.left === next.left &&
      prev.top === next.top &&
      prev.ox === next.ox &&
      prev.oy === next.oy
        ? prev
        : next
    )
    // items.length, not items: the title band rebuilds its item array on every
    // render, and the panel's size only changes with its row count.
  }, [menu.x, menu.y, menu.items.length])

  /**
   * The keyboard cursor. Arrows walk the list the focus is currently in (the
   * flyout is a nested `role=menu`, so it gets its own walk), Home/End jump,
   * Right hands the keyboard to a flyout and Left gives it back, and Escape
   * takes the flyout down before the menu.
   */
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
        // Only the flyout goes away, so this Escape must not also reach the
        // document-level handlers that would close the whole menu.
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
      // The walk wraps: a menu's ends are not a wall you have to look for.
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
      // The flyout renders on the next pass; the focus follows it there.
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
    // The flyout's own entrance grows from the edge it shares with its parent
    // row, which is off the panel's left edge when it flies right.
    setSubmenuPos({ left, top, ox: parent.left - left, oy: parent.top - 4 - top })
    setOpenSubmenu(item.label)
  }

  /**
   * Parent rows open (or re-open) their panel; sibling rows start the grace
   * period instead of closing it outright, so the diagonal path to an open
   * flyout stays alive.
   */
  const handleHover = (item: ContextMenuItem, el: HTMLElement): void => {
    if (item.children !== undefined) {
      openSubmenuFor(item, el)
    } else {
      scheduleSubmenuClose()
    }
  }

  /** Clicking an open parent toggles its panel closed. */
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

/** Returns a context-menu state from a mouse event, clamped to the window. */
export function menuStateFromEvent(
  e: { clientX: number; clientY: number },
  items: ReadonlyArray<ContextMenuItem>
): ContextMenuState {
  return { x: e.clientX, y: e.clientY, items }
}
