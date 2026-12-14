import { describe, expect, it } from 'vitest'
import {
  MENU_MARGIN,
  SUBMENU_GAP,
  clampToViewport,
  placeSubmenu
} from '../src/renderer/src/menu-placement'

const viewport = { width: 1280, height: 800 }

describe('clampToViewport', () => {
  it('leaves a value that already fits untouched', () => {
    expect(clampToViewport(100, 200, 1280)).toBe(100)
  })

  it('pulls a value back to the largest far-edge position', () => {
    // 1280 - 300 - 4 = 976 is the largest left that keeps the box inside.
    expect(clampToViewport(1200, 300, 1280)).toBe(976)
  })

  it('never crosses the near-edge margin', () => {
    expect(clampToViewport(-40, 300, 1280)).toBe(MENU_MARGIN)
  })

  it('settles a box larger than the viewport at the margin', () => {
    // A menu taller than the window rides the top edge and scrolls inside.
    expect(clampToViewport(600, 900, 800)).toBe(MENU_MARGIN)
  })
})

describe('placeSubmenu', () => {
  const anchor = { left: 40, top: 700, right: 380 }
  const size = { width: 320, height: 430 }

  it('opens to the right of the parent row while there is room', () => {
    const p = placeSubmenu(anchor, size, viewport)
    expect(p.flipped).toBe(false)
    expect(p.left).toBe(anchor.right + SUBMENU_GAP)
  })

  it('pins the top to the row and the bottom to the window', () => {
    // 700 - 4 = 696 would run 430px tall past the 800px window, so the top
    // rides up to keep the panel's last row on screen.
    const p = placeSubmenu(anchor, size, viewport)
    expect(p.top).toBe(800 - 430 - MENU_MARGIN)
  })

  it('flips to the left of the row when the right side is tight', () => {
    const tight = { left: 900, top: 100, right: 1240 }
    const p = placeSubmenu(tight, size, viewport)
    expect(p.flipped).toBe(true)
    // 900 - 320 - 2 = 578, clear of the left margin.
    expect(p.left).toBe(578)
  })

  it('clamps a flipped panel that still does not fit', () => {
    const tight = { left: 300, top: 100, right: 960 }
    const p = placeSubmenu(tight, size, viewport)
    expect(p.flipped).toBe(true)
    // 300 - 320 - 2 = -22 → the near-edge margin wins.
    expect(p.left).toBe(MENU_MARGIN)
  })

  it('keeps a submenu taller than the viewport on screen', () => {
    const tall = placeSubmenu(anchor, { width: 240, height: 900 }, viewport)
    expect(tall.top).toBe(MENU_MARGIN)
  })
})
