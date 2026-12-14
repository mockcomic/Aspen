// Confirms the installed app.asar carries the context-menu placement fix:
// the measured-clamp component (transformOrigin flip) in the renderer
// bundle and the overflow-wrap rule in the stylesheet. Reads the archive
// directly (extractAll would demand every unpacked node-pty prebuild).
import { createRequire } from 'node:module'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const asar = require('@electron/asar')

const asarPath = join(process.env.LOCALAPPDATA, 'Programs', 'gitdesk', 'resources', 'app.asar')
const SEP = String.fromCharCode(92)
const segments = (f) => f.split(SEP).filter((s) => s.length > 0)

const entries = asar.listPackage(asarPath)
const top = entries.filter(f => segments(f).length === 1)
console.log('top-level entries:', top.join(' '))

const pkgEntry = top.find(f => segments(f)[0] === 'package.json')
if (pkgEntry === undefined) {
  console.log('NO package.json in asar')
  process.exit(1)
}
// extractFile wants the entry path without listPackage's leading separator.
const rel = (f) => (f.startsWith(SEP) ? f.slice(1) : f)
const pkg = JSON.parse(asar.extractFile(asarPath, rel(pkgEntry)).toString())
console.log('asar version:', pkg.version)

const assets = entries.filter(
  f => segments(f).length === 4 && segments(f)[1] === 'renderer' && segments(f)[2] === 'assets'
)
let cssWrapped = false
let cssScoped = false
let cssTopLayer = false
let jsMeasuredClamp = false
let jsFlipOrigin = false
for (const f of assets) {
  const text = asar.extractFile(asarPath, rel(f)).toString()
  if (f.endsWith('.css')) {
    if (text.includes('overflow-wrap: anywhere') || text.includes('overflow-wrap:anywhere')) cssWrapped = true
    if (text.includes('.menu-accel)') && text.includes('.menu-heading')) cssScoped = true
    if (text.includes('z-index: 1000') || text.includes('z-index:1000')) cssTopLayer = true
  }
  if (f.endsWith('.js')) {
    if (text.includes('transformOrigin')) jsMeasuredClamp = true
    if (text.includes('transformOrigin') && text.includes('top right')) jsFlipOrigin = true
  }
}
console.log('renderer assets:', assets.length)
console.log('css overflow-wrap:anywhere present:', cssWrapped)
console.log('css context-menu label selector present:', cssScoped)
console.log('js transformOrigin present:', jsMeasuredClamp)
console.log('js flipped-origin marker present:', jsFlipOrigin)

const expected = process.argv[2] ?? '0.3.7'
const ok =
  pkg.version === expected &&
  cssWrapped &&
  cssScoped &&
  cssTopLayer &&
  jsMeasuredClamp &&
  jsFlipOrigin
console.log(ok ? 'ASAR VERIFIED: fix is in the installed build' : 'ASAR CHECK INCOMPLETE')
process.exitCode = ok ? 0 : 1
