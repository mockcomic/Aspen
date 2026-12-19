import type { JSX } from 'react'
import type { ITerminalOptions, Terminal as XtermTerminal } from '@xterm/xterm'
import type { FitAddon } from '@xterm/addon-fit'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useStore, useStoreState, type TerminalRunRequest } from '../store'
import { call, onTerminalExit, onTerminalOutput } from '../api'
import {
  closeTab,
  emptyStrip,
  openTab,
  selectTab,
  type TabStrip,
  type TerminalTab
} from '../terminal-tabs'

interface TerminalPanelProps {
  readonly repoId: string
  readonly repoPath: string
  readonly repoName: string
  readonly run: TerminalRunRequest | null
  readonly onRunConsumed: () => void
}

const TERMINAL_FONT = [
  "'MesloLGS Nerd Font Mono'",
  "'Meslo LG S Nerd Font Mono'",
  "'JetBrainsMono Nerd Font Mono'",
  "'JetBrainsMono Nerd Font'",
  "'FiraCode Nerd Font Mono'",
  "'Hack Nerd Font Mono'",
  "'Cascadia Code'",
  "'Cascadia Mono'",
  "'Consolas'",
  "'SFMono-Regular'",
  'Menlo',
  'monospace'
].join(', ')

const ANSI_LIGHT = [
  '#24292f', '#cf222e', '#116329', '#4d3800',
  '#0969da', '#8250df', '#1b7c83', '#6e7781',
  '#57606a', '#a40e26', '#1a7f37', '#7d5300',
  '#218bff', '#a475f9', '#3192aa', '#8c959f'
] as const
const ANSI_DARK = [
  '#0d1117', '#ff7b72', '#3fb950', '#d29922',
  '#58a6ff', '#bc8cff', '#39c5cf', '#b1bac4',
  '#6e7681', '#ffa198', '#56d364', '#e3b341',
  '#79c0ff', '#d2a8ff', '#56d4dd', '#f0f6fc'
] as const

function terminalTheme(): ITerminalOptions['theme'] {
  const css = getComputedStyle(document.documentElement)
  const read = (name: string): string => css.getPropertyValue(name).trim()
  const dark = document.documentElement.getAttribute('data-theme-base') === 'dark'
  const ansi = dark ? ANSI_DARK : ANSI_LIGHT
  return {
    background: read('--bg') || (dark ? '#0d1117' : '#ffffff'),
    foreground: read('--text') || (dark ? '#e6edf3' : '#1f2328'),
    cursor: read('--accent') || '#0969da',
    cursorAccent: read('--bg') || (dark ? '#0d1117' : '#ffffff'),
    selectionBackground: read('--bg-selected') || '#0969da',
    selectionForeground: read('--on-accent') || '#ffffff',
    black: ansi[0], red: ansi[1], green: ansi[2], yellow: ansi[3],
    blue: ansi[4], magenta: ansi[5], cyan: ansi[6], brightBlack: ansi[7],
    brightRed: ansi[8], brightGreen: ansi[9], brightYellow: ansi[10],
    brightBlue: ansi[11], brightMagenta: ansi[12], brightCyan: ansi[13],
    brightWhite: ansi[14], white: ansi[15]
  }
}

interface TabInfo {
  readonly label: string
  readonly sessionId: string | null
  readonly exitCode: number | null
  readonly error: string | null
}

const initialInfo: TabInfo = {
  label: 'Terminal',
  sessionId: null,
  exitCode: null,
  error: null
}

interface TerminalViewApi {
  readonly clear: () => void
  readonly restart: () => void
}

export function TerminalPanel({
  repoId,
  repoPath,
  repoName,
  run,
  onRunConsumed
}: TerminalPanelProps): JSX.Element {
  const store = useStore()
  const state = useStoreState()
  const runRef = useRef(run)
  const seenNonce = useRef<number | null>(null)
  const [strip, setStrip] = useState<TabStrip>(() => {
    const base = state.terminals[repoId]?.strip ?? emptyStrip
    const first = runRef.current
    if (first !== null) {
      seenNonce.current = first.nonce
      return openTab(base, { command: first.command, label: first.label }).strip
    }
    if (base.tabs.length === 0) return openTab(base).strip
    return base
  })
  const [infos, setInfos] = useState<Readonly<Record<number, TabInfo>>>({})
  const apis = useRef(new Map<number, TerminalViewApi>()).current

  const reportInfo = useCallback((id: number, patch: Partial<TabInfo>): void => {
    setInfos(prev => ({ ...prev, [id]: { ...(prev[id] ?? initialInfo), ...patch } }))
  }, [])

  useEffect(() => {
    if (run === null) return
    if (seenNonce.current !== run.nonce) {
      seenNonce.current = run.nonce
      setStrip(current => openTab(current, { command: run.command, label: run.label }).strip)
    }
    onRunConsumed()
  }, [run, onRunConsumed])

  useEffect(() => {
    store.updateTerminalStrip(strip)
  }, [strip, store])

  const closeTabWithSession = (tabId: number): void => {
    const sid = infos[tabId]?.sessionId
    if (sid !== null && sid !== undefined) void call('terminalKill', sid)
    setStrip(current => closeTab(current, tabId).strip)
  }

  const active = strip.activeId === null ? null : strip.tabs.find(tab => tab.id === strip.activeId) ?? null
  const activeInfo = active === null ? null : (infos[active.id] ?? initialInfo)
  const apiOfActive = (): TerminalViewApi | null =>
    strip.activeId === null ? null : apis.get(strip.activeId) ?? null

  const tabTitle = (tab: TerminalTab): string => {
    const reported = (infos[tab.id] ?? initialInfo).label
    return reported === initialInfo.label && tab.label !== undefined ? tab.label : reported
  }

  return (
    <section
      className="terminal-panel"
      aria-label="Integrated terminal"
      {...(activeInfo?.sessionId !== null && activeInfo !== null
        ? { 'data-session': activeInfo.sessionId }
        : {})}
    >
      <header className="terminal-bar">
        <span className="terminal-tabs" role="tablist" aria-label="Terminal sessions">
          {strip.tabs.map((tab, index) => {
            const isActive = tab.id === strip.activeId
            return (
              <span
                key={tab.id}
                className={isActive ? 'terminal-tab active' : 'terminal-tab'}
                role="tab"
                aria-selected={isActive}
              >
                <button
                  className="terminal-tab-label"
                  type="button"
                  title={repoPath}
                  onClick={() => setStrip(current => selectTab(current, tab.id))}
                >
                  {tabTitle(tab)}
                  <span className="terminal-tab-index">{index + 1}</span>
                </button>
                <button
                  className="terminal-tab-close"
                  type="button"
                  aria-label={`Close ${tabTitle(tab)} session`}
                  title="Close this terminal"
                  onClick={() => closeTabWithSession(tab.id)}
                >
                  ×
                </button>
              </span>
            )
          })}
          <button
            className="terminal-new"
            type="button"
            title="New terminal"
            aria-label="New terminal"
            onClick={() => setStrip(current => openTab(current).strip)}
          >
            +
          </button>
        </span>
        <span className="terminal-repo" title={repoPath}>
          {repoName}
        </span>
        {activeInfo !== null && activeInfo.exitCode !== null && (
          <span className="terminal-exit">
            process exited with code {activeInfo.exitCode} —{' '}
            <button className="mini" onClick={() => apiOfActive()?.restart()}>
              Restart session
            </button>
          </span>
        )}
        {activeInfo !== null && activeInfo.error !== null && (
          <span className="terminal-error" title={activeInfo.error}>
            {activeInfo.error}
          </span>
        )}
        <span className="terminal-actions">
          <button
            className="mini"
            title="Clear the scrollback"
            onClick={() => apiOfActive()?.clear()}
          >
            Clear
          </button>
          <button
            className="mini"
            title="Start a new shell for this tab (the old one is ended)"
            onClick={() => apiOfActive()?.restart()}
          >
            Restart
          </button>
          <button
            className="mini"
            title="Close the terminal panel"
            onClick={() => store.toggleTerminal()}
          >
            Close
          </button>
        </span>
      </header>
      <div className="terminal-body">
        {strip.tabs.map(tab => (
          <TerminalView
            key={tab.id}
            repoPath={repoPath}
            command={tab.command}
            label={tab.label}
            active={tab.id === strip.activeId}
            tabId={tab.id}
            onInfo={patch => reportInfo(tab.id, patch)}
            onApi={api => {
              if (api === null) apis.delete(tab.id)
              else apis.set(tab.id, api)
            }}
          />
        ))}
      </div>
    </section>
  )
}

interface TerminalViewProps {
  readonly repoPath: string
  readonly command?: string
  readonly label?: string
  readonly tabId: number
  readonly active: boolean
  readonly onInfo: (patch: Partial<TabInfo>) => void
  readonly onApi: (api: TerminalViewApi | null) => void
}

function TerminalView({
  repoPath,
  command,
  label,
  tabId,
  active,
  onInfo,
  onApi
}: TerminalViewProps): JSX.Element {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const termRef = useRef<XtermTerminal | null>(null)
  const infoRef = useRef(onInfo)
  const apiRef = useRef(onApi)
  infoRef.current = onInfo
  apiRef.current = onApi
  const [spawnNonce, setSpawnNonce] = useState(0)

  useEffect(() => {
    const host = hostRef.current
    if (host === null) return
    let disposed = false
    let term: XtermTerminal | null = null
    let sessionId: string | null = null
    let unsubOutput = (): void => {}
    let unsubExit = (): void => {}
    let resizeObserver: ResizeObserver | null = null
    let themeWatcher: MutationObserver | null = null
    let resizeTimer: ReturnType<typeof setTimeout> | null = null
    infoRef.current({ ...initialInfo })

    const onContextMenu = (event: Event): void => {
      event.preventDefault()
      void navigator.clipboard
        ?.readText()
        .then(text => termRef.current?.paste(text))
        .catch(() => {})
      }
      host.addEventListener('contextmenu', onContextMenu)
    let onMouseUp: (() => void) | null = null

    void (async () => {
      const [{ Terminal }, { FitAddon }, { WebLinksAddon }] = await Promise.all([
        import('@xterm/xterm'),
        import('@xterm/addon-fit'),
        import('@xterm/addon-web-links'),
        import('@xterm/xterm/css/xterm.css')
      ])
      if (disposed) return

      const terminal = new Terminal({
        allowProposedApi: true,
        cursorBlink: true,
        fontFamily: TERMINAL_FONT,
        fontSize: 13,
        scrollback: 5000,
        theme: terminalTheme()
      })
      term = terminal
      termRef.current = terminal
      const fit: FitAddon = new FitAddon()
      terminal.loadAddon(fit)
      onMouseUp = () => {
        if (terminal.hasSelection()) {
          void navigator.clipboard?.writeText(terminal.getSelection())
        }
      }
      host.addEventListener('mouseup', onMouseUp)
      terminal.loadAddon(
        new WebLinksAddon((event, uri) => {
          event.preventDefault()
          void call('openExternal', uri)
        })
      )
      terminal.attachCustomKeyEventHandler(e => {
        if (e.type !== 'keydown' || (!e.ctrlKey && !e.metaKey)) return true
        const key = e.key.toLowerCase()
        if (key === 'v') {
          e.preventDefault()
          void navigator.clipboard?.readText().then(text => terminal.paste(text)).catch(() => {})
          return false
        }
        if (key === 'c' && !e.shiftKey && terminal.hasSelection()) {
void navigator.clipboard?.writeText(terminal.getSelection()).catch(() => {})
          return false
        }
        return true
      })
      terminal.open(host)
      let attachPending = true
      const pendingInput: string[] = []
      terminal.onData(data => {
        if (sessionId !== null) void call('terminalWrite', sessionId, data)
        else if (attachPending) pendingInput.push(data)
      })
      apiRef.current({
        clear: () => terminal.clear(),
        restart: () => {
          const sid = sessionId
          if (sid !== null) {
            void call('terminalKill', sid)
            sessionId = null
          }
          setSpawnNonce(n => n + 1)
        }
      })
      try {
        fit.fit()
      } catch {
      }
      const dims = fit.proposeDimensions() ?? { cols: 80, rows: 24 }

      try {
        const info = await call(
          'terminalAttach',
          repoPath,
          dims.cols,
          dims.rows,
          tabId
        )
        if (disposed) {
          void call('terminalKill', info.id)
          return
        }
        sessionId = info.id
        infoRef.current({
          label: label ?? info.shellLabel,
          sessionId: info.id
        })
        terminal.focus()
        attachPending = false
        for (const data of pendingInput) void call('terminalWrite', info.id, data)
        unsubOutput = onTerminalOutput((id, data) => {
          if (id === sessionId) terminal.write(data)
        })
        unsubExit = onTerminalExit((id, code) => {
          if (id === sessionId) {
            sessionId = null
            infoRef.current({ exitCode: code, sessionId: null })
          }
        })
        if (command !== undefined && info.fresh) {
          void call('terminalWrite', sessionId, `${command}\r`)
        }
      } catch (err) {
        attachPending = false
        infoRef.current({
          error: err instanceof Error ? err.message : String(err),
          sessionId: null
        })
        return
      }

      const refit = (): void => {
        if (sessionId === null) return
        if (host.offsetParent === null) return
        try {
          fit.fit()
        } catch {
          return
        }
        const next = fit.proposeDimensions()
        if (next !== undefined) void call('terminalResize', sessionId, next.cols, next.rows)
      }
      resizeObserver = new ResizeObserver(() => {
        if (resizeTimer !== null) clearTimeout(resizeTimer)
        resizeTimer = setTimeout(refit, 100)
      })
      resizeObserver.observe(host)

      themeWatcher = new MutationObserver(() => {
        terminal.options.theme = terminalTheme()
      })
      themeWatcher.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme', 'data-theme-base']
      })
    })()

    return () => {
      disposed = true
      if (resizeTimer !== null) clearTimeout(resizeTimer)
      host.removeEventListener('contextmenu', onContextMenu)
      if (onMouseUp !== null) host.removeEventListener('mouseup', onMouseUp)
      unsubOutput()
      unsubExit()
      resizeObserver?.disconnect()
      themeWatcher?.disconnect()
      if (termRef.current === term) termRef.current = null
      apiRef.current(null)
      term?.dispose()
      sessionId = null
    }
  }, [repoPath, command, label, tabId, spawnNonce])

  useEffect(() => {
    if (active) termRef.current?.focus()
  }, [active])

  return (
    <div
      className={active ? 'terminal-host' : 'terminal-host terminal-host-hidden'}
      ref={hostRef}
      data-terminal-tab={tabId}
    />
  )
}
