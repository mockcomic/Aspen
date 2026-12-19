import { app, BrowserWindow } from 'electron'
import { join } from 'path'
import { buildAppMenu } from './menu'
import { registerIpc } from './ipc'
import { applyTheme, createMainWindow, getMainWindow } from './windows'
import { getThemeSetting } from './settings'
import { initCrashLogging } from './diagnostics'
import { handleCliCommand } from './cli'
import { parseCliArgs } from './cli-parse'
import { stopWatching } from './watcher'
import { initRepoScan, scheduleScan, stopRepoScan } from './repo-scan'
import { terminalManager } from './terminal'
import { configureGitBroker } from './git/sandbox'
import { migrateFromGitDesk } from './migrate'
import { initUpdates } from './updates'

if (process.env['ELECTRON_RENDERER_URL'] !== undefined) {
  app.setPath('userData', join(process.cwd(), '.userdata-dev'))
}

const cdpPort = process.env['ASPEN_CDP_PORT'] ?? process.env['GITDESK_CDP_PORT']
if (cdpPort !== undefined && cdpPort !== '') {
  app.commandLine.appendSwitch('remote-debugging-port', cdpPort)
  app.commandLine.appendSwitch('remote-allow-origins', '*')
}

const profileOverride = process.env['ASPEN_PROFILE'] ?? process.env['GITDESK_PROFILE']
if (profileOverride !== undefined && profileOverride !== '') {
  app.setPath('userData', profileOverride)
}

function cliUserArgs(argv: ReadonlyArray<string>): string[] {
  const rest = argv.slice(1)
  let start = 0
  while (start < rest.length && (rest[start] ?? '').startsWith('-')) start += 1
  return rest.slice(start)
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    const window = getMainWindow()
    if (window !== null) {
      if (window.isMinimized()) window.restore()
      window.focus()
    }

    void handleCliCommand(parseCliArgs(cliUserArgs(argv)))
  })

  void app.whenReady().then(async () => {
    await migrateFromGitDesk()
    initCrashLogging()
    app.setAppUserModelId('com.kh.gitdesk')

    applyTheme(await getThemeSetting())
    configureGitBroker({ queueDir: join(app.getPath('userData'), 'git-broker') })
    registerIpc()
    buildAppMenu()
    const mainWindow = createMainWindow(process.env['ELECTRON_RENDERER_URL'])

    void handleCliCommand(parseCliArgs(cliUserArgs(process.argv)))

    initUpdates()

    void initRepoScan()
    mainWindow.on('focus', () => scheduleScan())

    app.on('activate', () => {
      const windows = BrowserWindow.getAllWindows()
      if (windows.length === 0) {
        const created = createMainWindow(process.env['ELECTRON_RENDERER_URL'])
        created.on('focus', () => scheduleScan())
      } else {
        for (const window of windows) {
          if (window.isMinimized()) window.restore()
          window.show()
          window.focus()
        }
      }
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('before-quit', () => {
    stopWatching()
    stopRepoScan()
    terminalManager.killAll()
  })
}
