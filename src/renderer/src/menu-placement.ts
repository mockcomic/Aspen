/**
 * Viewport placement for the floated context menu and its submenu panel
 * (components/ContextMenu.tsx). Pure math so the component stays thin and
 * the rules are testable (tests/menu-placement.test.ts): a floated surface
 * keeps a margin from every window edge, and the submenu prefers the right
 * of its parent row, flipping to the left when that side is tight.
 */

/** Breathing room between a floated surface and the window edge. */
export const MENU_MARGIN = 4

/** Gap between a submenu parent row and its side panel. */
export const SUBMENU_GAP = 2

/**
 * Pin one axis of a box inside the viewport: never past the far edge minus
 * the margin, never closer than the margin. A box larger than the viewport
 * settles at the margin and scrolls inside its own cap.
 */
export function clampToViewport(
  value: number,
  size: number,
  viewport: number
): number {
  return Math.max(MENU_MARGIN, Math.min(value, viewport - size - MENU_MARGIN))
}

/** The parent row's rect, in viewport coordinates, as the submenu's anchor. */
export interface SubmenuAnchor {
  readonly left: number
  readonly top: number
  readonly right: number
}

export interface SubmenuPlacement {
  readonly left: number
  readonly top: number
  /** True when the panel opened to the left of its parent row. */
  readonly flipped: boolean
}

/**
 * Place the submenu panel beside its parent row: right of the row while
 * that side has room for the panel's real width, otherwise flipped to the
 * left, then clamped into the viewport on both axes.
 */
export function placeSubmenu(
  anchor: SubmenuAnchor,
  size: { readonly width: number; readonly height: number },
  viewport: { readonly width: number; readonly height: number }
): SubmenuPlacement {
  const rightEdge = anchor.right + SUBMENU_GAP
  const flipped = rightEdge + size.width > viewport.width - MENU_MARGIN
  const left = clampToViewport(
    flipped ? anchor.left - size.width - SUBMENU_GAP : rightEdge,
    size.width,
    viewport.width
  )
  const top = clampToViewport(anchor.top - 4, size.height, viewport.height)
  return { left, top, flipped }
}
