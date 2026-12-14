import type { JSX } from 'react'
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

  /**
   * Pin every floated surface inside the viewport from its measured box.
   * Runs after every render, before paint, and again on window resize, so
   * the corrected position — never the first-pass estimate — is what reaches
   * the screen, and a window resized under an open menu stays honest.
   */
  const place = (): void => {
    const el = ref.current
    if (el !== null) {
      el.style.left = `${clampToViewport(menu.x, el.offsetWidth, window.innerWidth)}px`
      el.style.top = `${clampToViewport(menu.y, el.offsetHeight, window.innerHeight)}px`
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

  const openSubmenuFor = (item: ContextMenuItem, el: HTMLElement): void => {
    const parent = el.getBoundingClientRect()
    cancelSubmenuClose()
    setSubmenuAnchor({ left: parent.left, top: parent.top, right: parent.right })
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

  return createPortal(
    <>
      <div
        className="context-menu"
        ref={ref}
        style={{
          left: clampToViewport(menu.x, MENU_MIN_WIDTH, window.innerWidth),
          top: clampToViewport(menu.y, estimateHeight(menu.items), window.innerHeight),
          minWidth: MENU_MIN_WIDTH
        }}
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
