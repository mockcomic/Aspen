import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { themeBase, themeFrame } from '../src/shared/themes'
import type { ThemeId } from '../src/shared/themes'

interface FakeWindow {
  webContents: {
    id: number
    url: string
    getURL(): string
    setWindowOpenHandler(fn: (info: { url: string }) => { action: string }): void
    on(event: string, cb: (...args: unknown[]) => void): void
    fire(event: string, ...args: unknown[]): void
    fireOpen(url: string): { action: string } | null
  }
  options: Record<string, unknown>
  destroyed: boolean
  maximized: boolean
  bounds: { x: number; y: number; width: number; height: number }
  backgroundColors: string[]
  overlays: unknown[]
  loadedUrls: string[]
  loadedFiles: string[]
  on(event: string, cb: (...args: unknown[]) => void): void
  fire(event: string, ...args: unknown[]): void
  isDestroyed(): boolean
  getBounds(): { x: number; y: number; width: number; height: number }
  isMaximized(): boolean
  maximize(): void
  setBackgroundColor(color: string): void
  setTitleBarOverlay(overlay: unknown): void
  loadURL(url: string): void
  loadFile(file: string): void
}

const m = vi.hoisted(() => ({
  made: [] as FakeWindow[],
  nextContentsId: 500,
  shouldUseDarkColors: false,
  displayMatching: vi.fn(() => ({})) as ReturnType<typeof vi.fn>,
  openExternal: vi.fn(),
  userData: '',
  themeSource: '',
  nativeThemeHandlers: [] as Array<() => void>,
  logDiag: vi.fn()
}))

vi.mock('electron', () => {
  class FakeWebContents {
    public id: number
    public url = 'file:///app/index.html'
    private handlers = new Map<string, Array<(...args: unknown[]) => void>>()
    private openHandler: ((info: { url: string }) => { action: string }) | null = null
    constructor(id: number) {
      this.id = id
    }
    getURL(): string {
      return this.url
    }
    setWindowOpenHandler(fn: (info: { url: string }) => { action: string }): void {
      this.openHandler = fn
    }
    on(event: string, cb: (...args: unknown[]) => void): void {
      const list = this.handlers.get(event) ?? []
      list.push(cb)
      this.handlers.set(event, list)
    }
    fire(event: string, ...args: unknown[]): void {
      for (const cb of this.handlers.get(event) ?? []) cb(...args)
    }
    fireOpen(url: string): { action: string } | null {
      return this.openHandler === null ? null : this.openHandler({ url })
    }
  }
  class FakeWindowImpl implements FakeWindow {
    public webContents = new FakeWebContents(m.nextContentsId++)
    private handlers = new Map<string, Array<(...args: unknown[]) => void>>()
    public destroyed = false
    public maximized = false
    public bounds = { x: 0, y: 0, width: 1280, height: 840 }
    public backgroundColors: string[] = []
    public overlays: unknown[] = []
    public loadedUrls: string[] = []
    public loadedFiles: string[] = []
    constructor(public options: Record<string, unknown>) {
      m.made.push(this as unknown as FakeWindow)
    }
    on(event: string, cb: (...args: unknown[]) => void): void {
      const list = this.handlers.get(event) ?? []
      list.push(cb)
      this.handlers.set(event, list)
    }
    fire(event: string, ...args: unknown[]): void {
      for (const cb of this.handlers.get(event) ?? []) cb(...args)
    }
    isDestroyed(): boolean {
      return this.destroyed
    }
    getBounds(): { x: number; y: number; width: number; height: number } {
      return this.bounds
    }
    isMaximized(): boolean {
      return this.maximized
    }
    maximize(): void {
      this.maximized = true
    }
    setBackgroundColor(color: string): void {
      this.backgroundColors.push(color)
    }
    setTitleBarOverlay(overlay: unknown): void {
      this.overlays.push(overlay)
    }
    loadURL(url: string): void {
      this.loadedUrls.push(url)
    }
    loadFile(file: string): void {
      this.loadedFiles.push(file)
    }
  }
  return {
    BrowserWindow: Object.assign(FakeWindowImpl, {
      getAllWindows: () => m.made.filter(w => !w.destroyed)
    }),
    nativeTheme: {
      get shouldUseDarkColors(): boolean {
        return m.shouldUseDarkColors
      },
      get themeSource(): string {
        return m.themeSource
      },
      set themeSource(value: string) {
        m.themeSource = value
      },
      on: (event: string, cb: () => void) => {
        if (event === 'updated') m.nativeThemeHandlers.push(cb)
      }
    },
    screen: { getDisplayMatching: m.displayMatching },
    shell: { openExternal: m.openExternal },
    app: {
      getPath: () => m.userData,
      on: vi.fn(),
      getName: () => 'Aspen',
      getVersion: () => '0.0.0-test'
    },
    safeStorage: {
      isEncryptionAvailable: () => false,
      encryptString: (s: string) => Buffer.from(s, 'utf8'),
      decryptString: (b: Buffer) => b.toString('utf8')
    },
    dialog: { showOpenDialog: vi.fn() },
    clipboard: { writeText: vi.fn() },
    ipcMain: { handle: vi.fn() }
  }
})

vi.mock('../src/main/diagnostics', () => ({
  logDiagnostics: m.logDiag
}))

import {
  applyTheme,
  createMainWindow,
  getMainWindow,
  isTrustedSender,
  windowIcon
} from '../src/main/windows'

const roots: string[] = []

function userDataDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'aspen-windows-'))
  roots.push(dir)
  m.userData = dir
  return dir
}

function stateFile(dir: string): string {
  return join(dir, 'window-state.json')
}

function makeWindow(devServerUrl?: string): FakeWindow {
  return createMainWindow(devServerUrl) as unknown as FakeWindow
}

beforeEach(() => {
  m.made.length = 0
  m.shouldUseDarkColors = false
  m.themeSource = ''
  m.displayMatching.mockReturnValue({})
  m.openExternal.mockReset()
  m.openExternal.mockImplementation(async () => undefined)
  m.logDiag.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
})

afterAll(() => {
  for (const dir of roots) rmSync(dir, { recursive: true, force: true })
})

describe('createMainWindow', () => {
  it('opens at the default size and loads the renderer file', () => {
    const dir = userDataDir()
    const window = makeWindow(undefined)
    expect(window.options.width).toBe(1280)
    expect(window.options.height).toBe(840)
    expect(window.options.minWidth).toBe(960)
    expect(window.options.minHeight).toBe(600)
    expect(window.loadedFiles.join().replace(/\\/g, '/')).toContain('renderer/index.html')
    expect(window.loadedUrls).toEqual([])
    expect(getMainWindow()).toBe(window)
    expect(isTrustedSender(window.webContents.id)).toBe(true)
    expect(isTrustedSender(window.webContents.id + 1)).toBe(false)
    expect(existsSafe(stateFile(dir))).toBe(false)
  })

  it('loads the dev server URL when given', () => {
    userDataDir()
    const window = makeWindow('http://localhost:5173')
    expect(window.loadedUrls).toEqual(['http://localhost:5173'])
  })

  it('restores a saved on-screen state', () => {
    const dir = userDataDir()
    writeFileSync(
      stateFile(dir),
      JSON.stringify({ x: 10, y: 20, width: 1100, height: 700, maximized: true }),
      'utf8'
    )
    m.displayMatching.mockReturnValue({})
    const window = makeWindow(undefined)
    expect(window.options.x).toBe(10)
    expect(window.options.y).toBe(20)
    expect(window.options.width).toBe(1100)
    expect(window.options.height).toBe(700)
    expect(window.maximized).toBe(true)
  })

  it('ignores a saved state below the minimum size', () => {
    const dir = userDataDir()
    writeFileSync(
      stateFile(dir),
      JSON.stringify({ x: 10, y: 20, width: 500, height: 400 }),
      'utf8'
    )
    const window = makeWindow(undefined)
    expect(window.options.width).toBe(1280)
    expect(window.options.height).toBe(840)
    expect(window.options.x).toBeUndefined()
  })

  it('keeps the size but drops the position when the display is gone', () => {
    const dir = userDataDir()
    writeFileSync(
      stateFile(dir),
      JSON.stringify({ x: 5000, y: 5000, width: 1400, height: 900, maximized: true }),
      'utf8'
    )
    m.displayMatching.mockReturnValue(undefined)
    const window = makeWindow(undefined)
    expect(window.options.width).toBe(1400)
    expect(window.options.height).toBe(900)
    expect(window.options.x).toBeUndefined()
    expect(window.maximized).toBe(false)
  })

  it('saves the bounds when the window closes', () => {
    const dir = userDataDir()
    const window = makeWindow(undefined)
    window.bounds = { x: 5, y: 6, width: 1300, height: 900 }
    window.maximized = true
    window.fire('close')
    const stored = JSON.parse(readFileSync(stateFile(dir), 'utf8')) as {
      x: number
      width: number
      maximized: boolean
    }
    expect(stored).toEqual({ x: 5, y: 6, width: 1300, height: 900, maximized: true })
  })

  it('debounces resize and move into one state save', () => {
    vi.useFakeTimers()
    const dir = userDataDir()
    const window = makeWindow(undefined)
    window.fire('resize')
    window.fire('move')
    vi.advanceTimersByTime(499)
    expect(existsSafe(stateFile(dir))).toBe(false)
    vi.advanceTimersByTime(1)
    expect(existsSafe(stateFile(dir))).toBe(true)
  })

  it('cancels a pending save when the window closes first', () => {
    vi.useFakeTimers()
    const dir = userDataDir()
    const window = makeWindow(undefined)
    window.fire('resize')
    window.fire('close')
    vi.advanceTimersByTime(1000)
    expect(existsSafe(stateFile(dir))).toBe(true)
  })

  it('clears trust and the main window reference on closed', () => {
    const window = makeWindow(undefined)
    const id = window.webContents.id
    window.fire('closed')
    expect(isTrustedSender(id)).toBe(false)
    expect(getMainWindow()).toBeNull()
  })

  it('returns null once the window is destroyed', () => {
    const window = makeWindow(undefined)
    window.destroyed = true
    expect(getMainWindow()).toBeNull()
  })
})

describe('navigation guards', () => {
  function navEvent(): { prevented: boolean; preventDefault: () => void } {
    const event = { prevented: false, preventDefault: () => { event.prevented = true } }
    return event
  }

  it('denies window.open and forwards http(s) targets to the shell', () => {
    const window = makeWindow(undefined)
    expect(window.webContents.fireOpen('https://github.com/x')).toEqual({ action: 'deny' })
    expect(m.openExternal).toHaveBeenCalledWith('https://github.com/x')
    m.openExternal.mockClear()
    expect(window.webContents.fireOpen('file:///etc/passwd')).toEqual({ action: 'deny' })
    expect(m.openExternal).not.toHaveBeenCalled()
  })

  it('allows same-origin navigations against the dev server', () => {
    const window = makeWindow('http://localhost:5173')
    const same = navEvent()
    window.webContents.fire('will-navigate', same, 'http://localhost:5173/page')
    expect(same.prevented).toBe(false)
    expect(m.openExternal).not.toHaveBeenCalled()
  })

  it('blocks and shells out cross-origin navigations', () => {
    const window = makeWindow('http://localhost:5173')
    const cross = navEvent()
    window.webContents.fire('will-navigate', cross, 'https://evil.example/x')
    expect(cross.prevented).toBe(true)
    expect(m.openExternal).toHaveBeenCalledWith('https://evil.example/x')
  })

  it('treats file navigations as cross-origin without shelling out', () => {
    const window = makeWindow(undefined)
    const event = navEvent()
    window.webContents.fire('will-navigate', event, 'file:///other/page.html')
    expect(event.prevented).toBe(true)
    expect(m.openExternal).not.toHaveBeenCalled()
  })

  it('survives an unparseable navigation url', () => {
    const window = makeWindow(undefined)
    const event = navEvent()
    window.webContents.fire('will-navigate', event, 'not a url')
    expect(event.prevented).toBe(true)
  })
})

describe('renderer diagnostics', () => {
  it('logs load failures, gone processes and unresponsiveness', () => {
    const window = makeWindow(undefined)
    window.webContents.fire('did-fail-load', {}, -102, 'ERR_FAILED', 'http://x/y')
    expect(m.logDiag).toHaveBeenCalledWith(
      'did-fail-load: code=-102 desc=ERR_FAILED url=http://x/y'
    )
    window.webContents.fire('render-process-gone', {}, { reason: 'crashed' })
    expect(m.logDiag).toHaveBeenCalledWith('window render-process-gone: reason=crashed')
    window.webContents.fire('unresponsive')
    expect(m.logDiag).toHaveBeenCalledWith('window unresponsive')
    window.webContents.fire('did-finish-load')
    expect(m.logDiag).toHaveBeenCalledWith('window did-finish-load: file:///app/index.html')
  })

  it('logs console messages whose level reads as error or warning', () => {
    const window = makeWindow(undefined)
    window.webContents.fire('console-message', {}, 'error', 'bad thing', 12, 'main.js')
    expect(m.logDiag).toHaveBeenCalledWith('renderer console (error) main.js:12: bad thing')
    m.logDiag.mockClear()
    window.webContents.fire('console-message', {}, 'warning', 'meh', 3, 'main.js')
    expect(m.logDiag).toHaveBeenCalledWith('renderer console (warning) main.js:3: meh')
    m.logDiag.mockClear()
    window.webContents.fire('console-message', {}, 1, 'info message', 1, 'main.js')
    expect(m.logDiag).not.toHaveBeenCalled()
  })
})

describe('theming', () => {
  it('paints the chrome and maps the theme source', () => {
    const window = makeWindow(undefined)
    applyTheme('dracula' as ThemeId)
    expect(m.themeSource).toBe(themeBase('dracula' as ThemeId, false))
    const painted = window.backgroundColors[window.backgroundColors.length - 1]
    expect(painted).toBe(themeFrame('dracula' as ThemeId, false).ground)
    if (process.platform === 'win32') {
      const overlay = window.overlays[window.overlays.length - 1]
      const frame = themeFrame('dracula' as ThemeId, false)
      expect(overlay).toEqual({ color: frame.frame, symbolColor: frame.symbols })
    }
  })

  it('keeps system as the theme source', () => {
    makeWindow(undefined)
    applyTheme('system')
    expect(m.themeSource).toBe('system')
  })

  it('repaints every window when the OS theme flips', () => {
    m.shouldUseDarkColors = true
    const first = makeWindow(undefined)
    const second = makeWindow(undefined)
    const before = first.backgroundColors.length
    for (const handler of m.nativeThemeHandlers) handler()
    expect(first.backgroundColors.length).toBeGreaterThan(before)
    expect(second.backgroundColors.length).toBeGreaterThan(0)
    expect(first.backgroundColors[first.backgroundColors.length - 1]).toBe(
      themeFrame('system', true).ground
    )
  })

  it('exposes the platform icon', () => {
    if (process.platform === 'win32') expect(windowIcon).toContain('aspen.ico')
    else expect(windowIcon).toContain('256x256.png')
  })
})

function existsSafe(path: string): boolean {
  try {
    readFileSync(path)
    return true
  } catch {
    return false
  }
}
