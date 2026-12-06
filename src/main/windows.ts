import { join } from 'path'
import { readFileSync, writeFileSync } from 'fs'
import { BrowserWindow, shell, nativeTheme, app, screen } from 'electron'
import { themeBase, themeFrame, type ThemeId } from '../shared/themes'
import { logDiagnostics } from './diagnostics'

let mainWindow: BrowserWindow | null = null

const trustedWebContents = new Set<number>()

let currentTheme: ThemeId = 'system'

const titleBarHeight = 40

// ---------------------------------------------------------------------------
// Window state persistence (GD's lib/window-state.ts)
// ---------------------------------------------------------------------------

interface WindowState {
  x: number
  y: number
  width: number
  height: number
  maximized: boolean
}

function stateFile(): string {
  return join(app.getPath('userData'), 'window-state.json')
}

function loadWindowState(): WindowState | null {
  try {
    const raw = JSON.parse(readFileSync(stateFile(), 'utf8')) as Partial<
      WindowState
    >
    if (
      typeof raw.x === 'number' &&
      typeof raw.y === 'number' &&
      typeof raw.width === 'number' &&
      typeof raw.height === 'number' &&
      raw.width >= 960 &&
      raw.height >= 600
    ) {
      return {
        x: raw.x,
        y: raw.y,
        width: raw.width,
        height: raw.height,
        maximized: raw.maximized === true
      }
    }
  } catch {
    // No or corrupt state file: fall back to defaults.
  }
  return null
}

function saveWindowState(window: BrowserWindow): void {
  try {
    if (window.isDestroyed()) return
    const bounds = window.getBounds()
    writeFileSync(
      stateFile(),
      JSON.stringify({ ...bounds, maximized: window.isMaximized() }),
      'utf8'
    )
  } catch {
    // Best-effort.
  }
}

function prefersDark(): boolean {
  return nativeTheme.shouldUseDarkColors
}

function paintWindowChrome(window: BrowserWindow): void {
  if (window.isDestroyed()) return
  const colors = themeFrame(currentTheme, prefersDark())
  window.setBackgroundColor(colors.ground)
  if (process.platform === 'win32') {
    window.setTitleBarOverlay({
      color: colors.frame,
      symbolColor: colors.symbols
    })
  }
}

nativeTheme.on('updated', () => {
  for (const window of BrowserWindow.getAllWindows()) paintWindowChrome(window)
})

export const windowIcon =
  process.platform === 'win32'
    ? join(__dirname, '../../resources/icons/aspen.ico')
    : join(__dirname, '../../resources/icons/png/256x256.png')

export function createMainWindow(devServerUrl: string | undefined): BrowserWindow {
  const colors = themeFrame(currentTheme, prefersDark())
  const saved = loadWindowState()
  const onScreen =
    saved !== null &&
    screen.getDisplayMatching({
      x: saved.x,
      y: saved.y,
      width: saved.width,
      height: saved.height
    }) !== undefined
  const window = new BrowserWindow({
    width: saved?.width ?? 1280,
    height: saved?.height ?? 840,
    ...(saved !== null && onScreen ? { x: saved.x, y: saved.y } : {}),
    minWidth: 960,
    minHeight: 600,
    backgroundColor: colors.ground,
    ...(process.platform === 'win32'
      ? {
          titleBarStyle: 'hidden' as const,
          titleBarOverlay: {
            color: colors.frame,
            symbolColor: colors.symbols,
            height: titleBarHeight
          }
        }
      : {}),
    icon: windowIcon,
    autoHideMenuBar: process.platform === 'win32',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false
    }
  })

  const contentsId = window.webContents.id
  trustedWebContents.add(contentsId)

  if (saved !== null && onScreen && saved.maximized) window.maximize()
  let saveTimer: ReturnType<typeof setTimeout> | null = null
  const scheduleSave = (): void => {
    if (saveTimer !== null) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      saveTimer = null
      saveWindowState(window)
    }, 500)
  }
  window.on('resize', scheduleSave)
  window.on('move', scheduleSave)
  window.on('close', () => {
    if (saveTimer !== null) clearTimeout(saveTimer)
    saveWindowState(window)
  })

  const appOrigin =
    devServerUrl !== undefined ? new URL(devServerUrl).origin : 'file:'
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url).catch(() => undefined)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, url) => {
    let same = false
    try {
      same = new URL(url).origin === appOrigin
    } catch {
      same = false
    }
    if (same) return
    event.preventDefault()
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url).catch(() => undefined)
  })

  window.webContents.on(
    'did-fail-load',
    (_event, errorCode, errorDescription, validatedUrl) => {
      logDiagnostics(
        `did-fail-load: code=${errorCode} desc=${errorDescription} url=${validatedUrl}`
      )
    }
  )
  window.webContents.on(
    'render-process-gone',
    (_event, details) => {
      logDiagnostics(
        `window render-process-gone: reason=${details.reason}`
      )
    }
  )
  window.webContents.on('unresponsive', () => {
    logDiagnostics('window unresponsive')
  })
  window.webContents.on('did-finish-load', () => {
    logDiagnostics(`window did-finish-load: ${window.webContents.getURL()}`)
  })
  window.webContents.on(
    'console-message',
    (
      _event,
      level: unknown,
      message: string,
      lineNumber: number,
      sourceId: string
    ) => {
      const levelName = String(level).toLowerCase()
      if (levelName.includes('error') || levelName.includes('warn')) {
        logDiagnostics(
          `renderer console (${levelName}) ${sourceId}:${lineNumber}: ${message}`
        )
      }
    }
  )

  window.on('closed', () => {
    trustedWebContents.delete(contentsId)
    if (mainWindow === window) mainWindow = null
  })

  if (devServerUrl !== undefined) {
    void window.loadURL(devServerUrl)
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'))
  }

  mainWindow = window
  return window
}

export function getMainWindow(): BrowserWindow | null {
  return mainWindow !== null && !mainWindow.isDestroyed() ? mainWindow : null
}

export function isTrustedSender(webContentsId: number): boolean {
  return trustedWebContents.has(webContentsId)
}

export function applyTheme(theme: ThemeId): void {
  currentTheme = theme
  nativeTheme.themeSource =
    theme === 'system' ? 'system' : themeBase(theme, nativeTheme.shouldUseDarkColors)
  for (const window of BrowserWindow.getAllWindows()) paintWindowChrome(window)
}
