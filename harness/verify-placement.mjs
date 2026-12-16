// Computed placement verification for the context-menu clipping fix.
//
// Simulates the two clamp algorithms against the real CSS metrics of every
// right-click menu shape in the app (the Review file menu, the commit menus,
// and the deep Ignore submenu) at window-edge anchors:
//
//   OLD  (HEAD)  estimates height as items.length*30 + 12 and width as 240,
//                which ignores separators, headings, wrapped labels and the
//                menu's real width — a menu right-clicked near a window edge
//                ran off it with its last rows cut away.
//   NEW  (fix)   measures the rendered box (offsetWidth/offsetHeight) and
//                pins it with menu-placement.ts's clampToViewport /
//                placeSubmenu — the very functions the component runs.
//
// Run: node harness/verify-placement.mjs
//
// Row metrics come from styles.css: .popover-item padding 7px top+bottom and
// the 13px Segoe UI text line (~17.2px at normal line-height) => ~31.2px
// rows; an extra wrapped text line is ~17.2px; .popover-sep is a 1px line
// with 4px margins => 9px; .menu-heading is 6px+2px padding around an 11px
// line => ~22px; the box carries 4px padding and a 1px border => 10px of
// chrome. Wrap counts for the deep Ignore submenu are approximate (±1 line)
// — the clipping they expose is 15-19px, well beyond that slack.

import {
  MENU_MARGIN,
  SUBMENU_GAP,
  clampToViewport,
  placeSubmenu
} from '../src/renderer/src/menu-placement.ts'

const VW = 1280
const VH = 800
const VIEWPORT = { width: VW, height: VH }

const ROW = 31.2
const LINE = 17.2
const SEP = 9
const HEAD = 22
const CHROME = 10
const MIN_W = 240 // the inline minWidth both versions share
const MAX_W = 320 // .context-menu max-width; long Ignore labels reach it

// ---------------------------------------------------------------- shapes
//
// `items` is what HEAD's listHeight counted (menu.items.length — separators
// riding an item via separatorBefore are NOT entries); the rendered metrics
// count what actually paints.

/** The Review queue's file menu: 6 entries, two of them separatorBefore. */
const FILE_MENU = {
  items: 6,
  rows: 6,
  seps: 2, // the two separatorBefore divs
  heads: 0,
  wrapExtra: 0 // short labels, no wrapping
}

/**
 * The Ignore submenu for a deep path (the harness's case): 14 entries —
 * 11 action rows, 2 standalone separator entries, and one heading entry
 * that also carries separatorBefore (3 rendered separators in all). The
 * folder label's unbroken 77-character token wraps to three lines and the
 * heading to two; each extra line is text the 30px-row estimate never sees.
 */
const IGNORE_SUBMENU = {
  items: 14,
  rows: 11,
  seps: 3,
  heads: 1,
  wrapExtra: 2 * LINE + LINE * 0.84 // folder label +2 lines, heading +1 short line
}

function realHeight(shape) {
  return CHROME + shape.rows * ROW + shape.seps * SEP + shape.heads * HEAD + shape.wrapExtra
}

/** HEAD's estimate: every entry a 30px row, plus 12px of chrome. */
function oldEstimate(items) {
  return items * 30 + 12
}

// ------------------------------------------------------------- algorithms

/** HEAD's main-menu clamp (ContextMenu.tsx at HEAD). */
function oldMain(x, y, shape) {
  return {
    x: Math.max(4, Math.min(x, VW - MIN_W - 4)),
    y: Math.max(4, Math.min(y, VH - oldEstimate(shape.items) - 4))
  }
}

/** HEAD's submenu placement: the 240px flip check and height estimate. */
function oldSubmenu(anchor, shape) {
  let left = anchor.right + SUBMENU_GAP
  if (left + MIN_W > VW - 4) {
    left = Math.max(4, anchor.left - MIN_W - SUBMENU_GAP)
  }
  const top = Math.max(4, Math.min(anchor.top - 4, VH - oldEstimate(shape.items) - 4))
  return { x: left, y: top }
}

/** The fix: measured boxes through the shipped placement functions. */
function newMain(x, y, size) {
  return {
    x: clampToViewport(x, size.width, VW),
    y: clampToViewport(y, size.height, VH)
  }
}

function newSubmenu(anchor, size) {
  const p = placeSubmenu(anchor, size, VIEWPORT)
  return { x: p.left, y: p.top, flipped: p.flipped }
}

// --------------------------------------------------------------- reporting

function overflowOf(pos, size) {
  return {
    right: Math.max(0, Math.round((pos.x + size.width - VW) * 10) / 10),
    bottom: Math.max(0, Math.round((pos.y + size.height - VH) * 10) / 10)
  }
}

function report(name, oldPos, oldSize, newPos, newSize) {
  const oldOverflow = overflowOf(oldPos, oldSize)
  const newOverflow = overflowOf(newPos, newSize)
  const oldClips = oldOverflow.right + oldOverflow.bottom > 0
  const newFits = newOverflow.right + newOverflow.bottom === 0
  const verdict = oldClips && newFits ? 'OLD CLIPPED, NEW FITS' : !oldClips && newFits ? 'both fit' : 'UNEXPECTED'
  console.log(
    name.padEnd(33) +
      ' old off: ' + JSON.stringify(oldOverflow).padEnd(30) +
      ' new off: ' + JSON.stringify(newOverflow).padEnd(20) +
      ' ' + verdict
  )
  return verdict
}

const results = []

// 1. File menu right-clicked near the window bottom (the reported bug):
//    the old clamp keeps 192px of room; the real box is ~215px tall.
{
  const shape = FILE_MENU
  const anchorY = VH - 46
  const size = { width: MIN_W, height: realHeight(shape) }
  results.push(report(
    'file menu, row near bottom',
    oldMain(170, anchorY, shape),
    size,
    newMain(170, anchorY, size),
    size
  ))
  console.log('   box: old estimate ' + oldEstimate(shape.items) + 'px vs real ' + size.height.toFixed(1) + 'px')
}

// 2. The same menu near the right edge: short labels keep the box at 240px,
//    so both versions fit — the estimate happens to be right here.
{
  const shape = FILE_MENU
  const size = { width: MIN_W, height: realHeight(shape) }
  results.push(report(
    'file menu, near right edge',
    oldMain(VW - 40, 200, shape),
    size,
    newMain(VW - 40, 200, size),
    size
  ))
}

// 3. The deep Ignore submenu, bottom-clamped: the old 432px estimate vs the
//    wrapped real box (~451px) — the last rows run off the window.
{
  const shape = IGNORE_SUBMENU
  const size = { width: MAX_W, height: realHeight(shape) }
  const anchor = { left: 175, top: VH - 60, right: 415 }
  results.push(report(
    'Ignore submenu, row near bottom',
    oldSubmenu(anchor, shape),
    size,
    newSubmenu(anchor, size),
    size
  ))
  console.log('   box: old estimate ' + oldEstimate(shape.items) + 'px vs real ~' + size.height.toFixed(1) + 'px')
}

// 4. The Ignore submenu in the right-edge band: the old flip check uses
//    240px, so a panel whose real width is 320px stays unflipped and runs
//    off the right edge by up to 80px. The fix flips on the measured width.
{
  const shape = IGNORE_SUBMENU
  const size = { width: MAX_W, height: realHeight(shape) }
  // Row right edge 995: left = 997 keeps 240px of room (1237 <= 1276) but the
  // real 320px box ends at 1317.
  const anchor = { left: 755, top: 300, right: 995 }
  const oldPos = oldSubmenu(anchor, shape)
  const newPos = newSubmenu(anchor, size)
  results.push(report('Ignore submenu, right-edge band', oldPos, size, newPos, size))
  console.log('   old left ' + oldPos.x + ' + real width ' + size.width + ' = ' + (oldPos.x + size.width) + ' > ' + VW + '; new flipped: ' + newPos.flipped)
}

// 5. Invariants: across an anchor grid, the new placement keeps every box
//    inside the viewport (or rides the margin when the box is bigger).
{
  let violations = 0
  let checked = 0
  for (let x = 0; x <= VW; x += 137) {
    for (let y = 0; y <= VH; y += 113) {
      for (const shape of [FILE_MENU, IGNORE_SUBMENU]) {
        const size = {
          width: shape === FILE_MENU ? MIN_W : MAX_W,
          height: realHeight(shape)
        }
        const pos = newMain(x, y, size)
        checked++
        if (pos.x < MENU_MARGIN - 0.01 || pos.y < MENU_MARGIN - 0.01) violations++
        if (size.width <= VW && pos.x + size.width > VW - MENU_MARGIN + 0.01) violations++
        if (size.height <= VH && pos.y + size.height > VH - MENU_MARGIN + 0.01) violations++
        const anchor = { left: x, top: y, right: x + 200 }
        const sub = newSubmenu(anchor, size)
        checked++
        if (sub.x < MENU_MARGIN - 0.01 || sub.y < MENU_MARGIN - 0.01) violations++
        if (size.width <= VW && sub.x + size.width > VW - MENU_MARGIN + 0.01) violations++
        if (size.height <= VH && sub.y + size.height > VH - MENU_MARGIN + 0.01) violations++
      }
    }
  }
  console.log('   ' + checked + ' placements checked')
  results.push(violations === 0 ? 'grid invariants hold' : 'GRID VIOLATIONS: ' + violations)
}

const clipped = results.filter(r => r === 'OLD CLIPPED, NEW FITS').length
console.log('')
console.log(
  clipped + ' of 4 edge cases: old clipped, new fits; invariants: ' +
    results[results.length - 1]
)
process.exitCode = clipped === 3 && results[results.length - 1] === 'grid invariants hold' ? 0 : 1
