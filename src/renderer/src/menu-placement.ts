
export const MENU_MARGIN = 4

export const SUBMENU_GAP = 2

export function clampToViewport(
  value: number,
  size: number,
  viewport: number
): number {
  return Math.max(MENU_MARGIN, Math.min(value, viewport - size - MENU_MARGIN))
}

export interface SubmenuAnchor {
  readonly left: number
  readonly top: number
  readonly right: number
}

export interface SubmenuPlacement {
  readonly left: number
  readonly top: number
  readonly flipped: boolean
}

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
