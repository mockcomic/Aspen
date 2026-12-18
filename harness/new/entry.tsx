import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import {
  ContextMenu,
  menuStateFromEvent,
  type ContextMenuItem,
  type ContextMenuState
} from '../../src/renderer/src/components/ContextMenu'
import '../../src/renderer/src/styles.css'


const params = new URLSearchParams(location.search)
const caseId = params.get('case') ?? 'bottom'

function fileMenu(): ContextMenuItem[] {
  const deep =
    'assets/textures/characters/hero-sheets/extended/preview-render@4x/composite/'
  return [
    { label: 'Open file' },
    { label: 'Show in Explorer' },
    { label: 'Copy path', separatorBefore: true },
    { label: 'Copy file name' },
    {
      label: 'Ignore',
      separatorBefore: true,
      title: 'Add .gitignore rules for this path',
      children: [
        { label: 'This file' },
        { label: '"hero@2x.png" at any depth' },
        { label: 'Extension "*.png" anywhere' },
        { label: '', separator: true },
        { label: `Folder "${deep}" (everything inside)` },
        { label: 'Only its direct contents' },
        { label: 'Root folder "assets/"' },
        {
          label: `Extension "*.png" inside "${deep}":`,
          heading: true,
          separatorBefore: true
        },
        { label: 'only this folder' },
        { label: '1 subfolder level down' },
        { label: '2 subfolder levels down' },
        { label: 'all subfolders (any depth)' },
        { label: '', separator: true },
        { label: 'All untracked files' }
      ]
    },
    { label: 'Discard changes', danger: true }
  ]
}

function anchorFor(): { x: number; y: number } {
  const vh = window.innerHeight
  if (caseId === 'right-submenu') return { x: 760, y: 160 }
  if (caseId === 'wrapping') return { x: 170, y: 90 }
  if (caseId === 'stacking') return { x: 400, y: 540 }
  return { x: 170, y: vh - 46 }
}

const ROWS = [
  'src/renderer/src/components/ChangesSidebar.tsx',
  'src/renderer/src/components/ContextMenu.tsx',
  'src/main/git/workflow.ts',
  'src/main/git/sync.ts',
  'assets/textures/characters/hero@2x.png',
  'assets/textures/characters/hero.uff',
  'DESIGN.md',
  'package.json',
  'tsconfig.web.json',
  'vitest.config.mjs'
]

const REPO_ROWS = [
  'mockcomic/Aspen',
  'mockcomic/BetterGitHub',
  'kh/aspen-tools',
  'mockcomic/site',
  'kh/git-broker',
  'mockcomic/docs',
  'kh/scratch',
  'mockcomic/labels',
  'kh/ci-scripts',
  'mockcomic/website'
]

function report(anchor: { x: number; y: number }): void {
  const rect = (el: Element | null): unknown => {
    if (el === null) return null
    const r = el.getBoundingClientRect()
    const h = el as HTMLElement
    return {
      left: Math.round(r.left),
      top: Math.round(r.top),
      right: Math.round(r.right),
      bottom: Math.round(r.bottom),
      width: Math.round(r.width),
      height: Math.round(r.height),
      overflowRight: Math.round(r.right - window.innerWidth),
      overflowBottom: Math.round(r.bottom - window.innerHeight),
      hScroll: h.scrollWidth - h.clientWidth
    }
  }
  const menuEl = document.querySelector('.context-menu')
  const menuRect = menuEl === null ? null : menuEl.getBoundingClientRect()

  let probe: { x: number; y: number } | null = null
  let topAtProbe: string | null = null
  if (menuRect !== null) {
    const toasts = document.querySelector('.toasts')?.getBoundingClientRect() ?? null
    const x0 = Math.max(menuRect.left, toasts === null ? -Infinity : toasts.left)
    const x1 = Math.min(menuRect.right, toasts === null ? Infinity : toasts.right)
    const y0 = Math.max(menuRect.top, toasts === null ? -Infinity : toasts.top)
    const y1 = Math.min(menuRect.bottom, toasts === null ? Infinity : toasts.bottom)
    const px = x0 < x1 ? (x0 + x1) / 2 : menuRect.left + menuRect.width / 2
    const py = y0 < y1 ? (y0 + y1) / 2 : menuRect.top + menuRect.height / 2
    probe = { x: Math.round(px), y: Math.round(py) }
    const el = document.elementFromPoint(px, py)
    topAtProbe =
      el === null
        ? 'none'
        : el.closest('.context-menu') !== null
          ? 'menu'
          : el.tagName.toLowerCase() +
            (el.className ? '.' + String(el.className).trim().split(/\s+/)[0] : '')
  }

  const data = {
    case: caseId,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    menu: rect(menuEl),
    submenu: rect(document.querySelector('.context-submenu')),
    leftOffset: menuRect === null ? null : Math.round(menuRect.left - anchor.x),
    probe,
    topAtProbe
  }
  const text = JSON.stringify(data)
  let pre = document.getElementById('report')
  if (pre === null) {
    pre = document.createElement('pre')
    pre.id = 'report'
    pre.style.display = 'none'
    document.body.appendChild(pre)
  }
  pre.textContent = text
  document.title = text
}

function App(): JSX.Element {
  const [menu, setMenu] = useState<ContextMenuState | null>(null)
  const [anchor] = useState(anchorFor)

  useEffect(() => {
    setMenu(menuStateFromEvent({ clientX: anchor.x, clientY: anchor.y }, fileMenu()))
  }, [anchor])

  useEffect(() => {
    const outer = window.setTimeout(() => {
      if (caseId === 'right-submenu' || caseId === 'wrapping') {
        const parent = Array.from(
          document.querySelectorAll<HTMLButtonElement>('.context-menu button.popover-item')
        ).find(b => b.textContent?.startsWith('Ignore') === true)
        parent?.click()
      }
      window.setTimeout(() => report(anchor), 450)
    }, 350)
    return () => window.clearTimeout(outer)
  }, [])

  if (caseId === 'stacking') {
    return (
      <div style={{ position: 'fixed', inset: 0, background: 'var(--bg-panel)' }}>
        <div className="dialog-overlay">
          <div className="dialog" style={{ width: 720, transform: 'translateZ(0)' }}>
            <div className="dialog-head">Manage repositories</div>
            <div className="dialog-body">
              {REPO_ROWS.map(name => (
                <div key={name} className="file-row">
                  <span className="status-glyph modified">●</span>
                  <span className="file-path">
                    <span className="file-name">{name}</span>
                  </span>
                </div>
              ))}
              <div style={{ position: 'relative' }}>
                <div className="file-row" style={{ background: 'var(--bg-hover)' }}>
                  <span className="status-glyph modified">●</span>
                  <span className="file-path">
                    <span className="file-name">src/main/git/sync.ts</span>
                  </span>
                </div>
                {menu !== null && <ContextMenu menu={menu} onClose={() => setMenu(null)} />}
              </div>
            </div>
          </div>
        </div>
        <div className="toasts" style={{ left: 14, maxWidth: 1252 }}>
          <div className="toast">
            <div className="toast-body">Pushed 3 commits to origin/main</div>
          </div>
          <div className="toast">
            <div className="toast-body">Fetched 12 new commits from origin</div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'var(--bg-panel)' }}>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          bottom: 0,
          width: 340,
          background: 'var(--bg)',
          borderRight: '1px solid var(--border)',
          overflow: 'hidden'
        }}
      >
        {ROWS.map(path => {
          const cut = path.lastIndexOf('/')
          return (
            <div key={path} className="file-row">
              <span className="status-glyph modified">●</span>
              <span className="file-path">
                <span className="file-dir">
                  {cut === -1 ? '' : path.slice(0, cut + 1)}
                </span>
                <span className="file-name">{path.slice(cut + 1)}</span>
              </span>
            </div>
          )
        })}
      </div>
      {menu !== null && <ContextMenu menu={menu} onClose={() => setMenu(null)} />}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
