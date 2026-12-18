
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
const MIN_W = 240
const MAX_W = 320


const FILE_MENU = {
  items: 6,
  rows: 6,
  seps: 2,
  heads: 0,
  wrapExtra: 0
}

const IGNORE_SUBMENU = {
  items: 14,
  rows: 11,
  seps: 3,
  heads: 1,
  wrapExtra: 2 * LINE + LINE * 0.84
}

function realHeight(shape) {
  return CHROME + shape.rows * ROW + shape.seps * SEP + shape.heads * HEAD + shape.wrapExtra
}

function oldEstimate(items) {
  return items * 30 + 12
}


function oldMain(x, y, shape) {
  return {
    x: Math.max(4, Math.min(x, VW - MIN_W - 4)),
    y: Math.max(4, Math.min(y, VH - oldEstimate(shape.items) - 4))
  }
}

function oldSubmenu(anchor, shape) {
  let left = anchor.right + SUBMENU_GAP
  if (left + MIN_W > VW - 4) {
    left = Math.max(4, anchor.left - MIN_W - SUBMENU_GAP)
  }
  const top = Math.max(4, Math.min(anchor.top - 4, VH - oldEstimate(shape.items) - 4))
  return { x: left, y: top }
}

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

{
  const shape = IGNORE_SUBMENU
  const size = { width: MAX_W, height: realHeight(shape) }
  const anchor = { left: 755, top: 300, right: 995 }
  const oldPos = oldSubmenu(anchor, shape)
  const newPos = newSubmenu(anchor, size)
  results.push(report('Ignore submenu, right-edge band', oldPos, size, newPos, size))
  console.log('   old left ' + oldPos.x + ' + real width ' + size.width + ' = ' + (oldPos.x + size.width) + ' > ' + VW + '; new flipped: ' + newPos.flipped)
}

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
