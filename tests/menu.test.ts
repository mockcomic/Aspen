import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MENU_ACTION_CHANNEL } from '../src/shared/ipc'

const m = vi.hoisted(() => ({
  buildFromTemplate: vi.fn(),
  setAppMenu: vi.fn(),
  quit: vi.fn(),
  getMainWindow: vi.fn(),
  send: vi.fn()
}))

vi.mock('electron', () => ({
  Menu: {
    buildFromTemplate: m.buildFromTemplate,
    setApplicationMenu: m.setAppMenu
  },
  app: {
    name: 'Aspen',
    quit: m.quit,
    getPath: () => '',
    on: vi.fn(),
    getVersion: () => '0.0.0-test'
  },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: (s: string) => Buffer.from(s, 'utf8'),
    decryptString: (b: Buffer) => b.toString('utf8')
  },
  shell: { openExternal: vi.fn() },
  clipboard: { writeText: vi.fn() },
  dialog: { showOpenDialog: vi.fn() },
  ipcMain: { handle: vi.fn() }
}))

vi.mock('../src/main/windows', () => ({
  getMainWindow: m.getMainWindow
}))

import { buildAppMenu, dispatchMenuAction, getMenuBarSpec, runMenuRole } from '../src/main/menu'

function fakeContents(): {
  send: ReturnType<typeof vi.fn>
  undo: ReturnType<typeof vi.fn>
  redo: ReturnType<typeof vi.fn>
  cut: ReturnType<typeof vi.fn>
  copy: ReturnType<typeof vi.fn>
  paste: ReturnType<typeof vi.fn>
  selectAll: ReturnType<typeof vi.fn>
  reload: ReturnType<typeof vi.fn>
  isDevToolsOpened: ReturnType<typeof vi.fn>
  openDevTools: ReturnType<typeof vi.fn>
  closeDevTools: ReturnType<typeof vi.fn>
  setZoomFactor: ReturnType<typeof vi.fn>
  getZoomFactor: ReturnType<typeof vi.fn>
} {
  return {
    send: m.send,
    undo: vi.fn(),
    redo: vi.fn(),
    cut: vi.fn(),
    copy: vi.fn(),
    paste: vi.fn(),
    selectAll: vi.fn(),
    reload: vi.fn(),
    isDevToolsOpened: vi.fn(() => false),
    openDevTools: vi.fn(),
    closeDevTools: vi.fn(),
    setZoomFactor: vi.fn(),
    getZoomFactor: vi.fn(() => 1)
  }
}

function fakeWindow() {
  return {
    webContents: fakeContents(),
    setFullScreen: vi.fn(),
    isFullScreen: vi.fn(() => false),
    close: vi.fn()
  }
}

beforeEach(() => {
  m.buildFromTemplate.mockReset()
  m.setAppMenu.mockReset()
  m.quit.mockReset()
  m.getMainWindow.mockReset()
  m.send.mockReset()
})

describe('dispatchMenuAction', () => {
  it('forwards the action to the renderer', () => {
    const window = fakeWindow()
    m.getMainWindow.mockReturnValue(window)
    dispatchMenuAction('commit')
    expect(m.send).toHaveBeenCalledWith(MENU_ACTION_CHANNEL, 'commit')
  })

  it('is a no-op without a main window', () => {
    m.getMainWindow.mockReturnValue(null)
    expect(() => dispatchMenuAction('commit')).not.toThrow()
    expect(m.send).not.toHaveBeenCalled()
  })
})

describe('getMenuBarSpec', () => {
  it('describes the six bands with actions and roles', () => {
    const bands = getMenuBarSpec()
    expect(bands.map(b => b.label)).toEqual(['File', 'Edit', 'View', 'Repository', 'History', 'Help'])
    const file = bands[0]
    expect(file.items[0]).toMatchObject({
      label: 'Manage repositories…',
      accelerator: 'Ctrl+T',
      action: 'manage-repositories'
    })
    const separators = file.items.filter(item => item.separator === true)
    expect(separators.length).toBe(1)
    const edit = bands[1]
    expect(edit.items[0]).toMatchObject({ label: 'Undo', role: 'undo', accelerator: 'Ctrl+Z' })
    if (process.platform === 'win32') {
      expect(edit.items[1]?.accelerator).toBe('Ctrl+Y')
      const quit = file.items.find(item => item.role === 'quit')
      expect(quit?.accelerator).toBe('Alt+F4')
    }
    const view = bands[2]
    expect(view.items[0]).toMatchObject({ label: 'Toggle Terminal', accelerator: 'Ctrl+`' })
    const repository = bands[3]
    expect(repository.items.some(item => item.action === 'commit')).toBe(true)
    expect(repository.items.some(item => item.action === 'push')).toBe(true)
    expect(bands[4].items.some(item => item.action === 'cherry-pick-commit')).toBe(true)
    expect(bands[5].items.some(item => item.action === 'install-cli')).toBe(true)
  })

  it('bands accelerators for the renderer menu bar', () => {
    const bands = getMenuBarSpec()
    const view = bands[2]
    const zoomIn = view.items.find(item => item.label === 'Zoom In')
    expect(zoomIn?.accelerator).toBe('Ctrl++')
    const terminal = view.items.find(item => item.label === 'Toggle Terminal')
    expect(terminal?.accelerator).toBe('Ctrl+`')
    const repository = bands[3]
    const commit = repository.items.find(item => item.action === 'commit')
    expect(commit?.accelerator).toBe('Ctrl+Enter')
  })
})

describe('runMenuRole', () => {
  it('routes editing and navigation roles to web contents', () => {
    const window = fakeWindow()
    m.getMainWindow.mockReturnValue(window)
    runMenuRole('undo')
    runMenuRole('redo')
    runMenuRole('cut')
    runMenuRole('copy')
    runMenuRole('paste')
    runMenuRole('selectAll')
    runMenuRole('reload')
    expect(window.webContents.undo).toHaveBeenCalled()
    expect(window.webContents.redo).toHaveBeenCalled()
    expect(window.webContents.cut).toHaveBeenCalled()
    expect(window.webContents.copy).toHaveBeenCalled()
    expect(window.webContents.paste).toHaveBeenCalled()
    expect(window.webContents.selectAll).toHaveBeenCalled()
    expect(window.webContents.reload).toHaveBeenCalled()
  })

  it('toggles devtools, zoom and fullscreen, closes and quits', () => {
    const window = fakeWindow()
    m.getMainWindow.mockReturnValue(window)
    runMenuRole('toggleDevTools')
    expect(window.webContents.openDevTools).toHaveBeenCalled()
    window.webContents.isDevToolsOpened.mockReturnValue(true)
    runMenuRole('toggleDevTools')
    expect(window.webContents.closeDevTools).toHaveBeenCalled()

    window.webContents.getZoomFactor.mockReturnValue(2.8)
    runMenuRole('zoomIn')
    expect(window.webContents.setZoomFactor).toHaveBeenLastCalledWith(3)
    window.webContents.getZoomFactor.mockReturnValue(0.4)
    runMenuRole('zoomOut')
    expect(window.webContents.setZoomFactor).toHaveBeenLastCalledWith(0.5)
    runMenuRole('resetZoom')
    expect(window.webContents.setZoomFactor).toHaveBeenLastCalledWith(1)

    runMenuRole('togglefullscreen')
    expect(window.setFullScreen).toHaveBeenCalledWith(true)
    runMenuRole('close')
    expect(window.close).toHaveBeenCalled()
    runMenuRole('quit')
    expect(m.quit).toHaveBeenCalled()
  })

  it('does nothing without a main window', () => {
    m.getMainWindow.mockReturnValue(null)
    expect(() => runMenuRole('undo')).not.toThrow()
    expect(() => runMenuRole('quit')).not.toThrow()
    expect(m.quit).not.toHaveBeenCalled()
  })
})

describe('buildAppMenu', () => {
  it('builds the native template with click handlers and separators', () => {
    const window = fakeWindow()
    m.getMainWindow.mockReturnValue(window)
    m.buildFromTemplate.mockImplementation((template: unknown) => ({ template }))
    buildAppMenu()
    const template = m.buildFromTemplate.mock.calls[0][0] as Array<{
      label: string
      submenu: Array<Record<string, unknown>>
    }>
    const labels = template.map(band => band.label)
    if (process.platform === 'win32') {
      expect(labels).toEqual(['File', 'Edit', 'View', 'Repository', 'History', 'Help'])
    } else {
      expect(labels[0]).toBe('File')
    }
    const fileBand = template.find(band => band.label === 'File')
    expect(fileBand).toBeDefined()
    const submenu = fileBand?.submenu ?? []
    expect(submenu.some(item => item.type === 'separator')).toBe(true)
    const manage = submenu.find(item => item.label === 'Manage repositories…')
    expect(manage?.accelerator).toBe('CmdOrCtrl+T')
    ;(manage?.click as () => void)()
    expect(m.send).toHaveBeenCalledWith(MENU_ACTION_CHANNEL, 'manage-repositories')
    const undo = template
      .find(band => band.label === 'Edit')
      ?.submenu.find(item => item.label === 'Undo')
    expect(undo).toMatchObject({ role: 'undo' })
    expect(m.setAppMenu).toHaveBeenCalled()
  })
})