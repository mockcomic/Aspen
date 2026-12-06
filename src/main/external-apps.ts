import { spawn } from 'child_process'
import { constants as fsConstants } from 'fs'
import { access, readFile, stat } from 'fs/promises'
import { homedir } from 'os'
import { posix as pathPosix, win32 as pathWin32 } from 'path'
import type { ExternalApp } from '../shared/models'
import { getPublicSettings } from './settings'


export type ExternalPlatform = 'win32' | 'darwin' | 'linux'

export type LaunchSpec =
  | { readonly kind: 'exec'; readonly command: string }
  | { readonly kind: 'cmdShim'; readonly shim: string }
  | { readonly kind: 'macOpen'; readonly appName: string }
  | { readonly kind: 'macFolder' }
  | { readonly kind: 'explorer' }

export interface DetectedApp {
  readonly app: ExternalApp
  readonly launch: LaunchSpec
}

export interface DetectDeps {
  readonly resolveCommand: (
    command: string,
    extraDirs: ReadonlyArray<string>
  ) => Promise<string | null>
  readonly exists: (path: string) => Promise<boolean>
  readonly readText: (path: string) => Promise<string | null>
  readonly env: NodeJS.ProcessEnv
  readonly home: string
}


interface PlatformProbe {
  readonly commands?: ReadonlyArray<string>
  readonly extraDirs?: (deps: DetectDeps) => ReadonlyArray<string>
  readonly paths?: (deps: DetectDeps) => ReadonlyArray<string>
  readonly appNames?: ReadonlyArray<string>
  readonly ownExes?: ReadonlyArray<string>
}

interface CatalogRow {
  readonly id: string
  readonly label: string
  readonly kind: 'editor'
  readonly win32?: PlatformProbe
  readonly darwin?: PlatformProbe
  readonly linux?: PlatformProbe
}

const WINDOWS_INSTALL_DIRS = (deps: DetectDeps): string[] => {
  const local = deps.env.LOCALAPPDATA ?? pathWin32.join(deps.home, 'AppData', 'Local')
  const pf = deps.env['ProgramFiles'] ?? 'C:\\Program Files'
  return [pathWin32.join(local, 'Programs'), pathWin32.join(pf)]
}

const winInstallPaths = (
  folder: string,
  exes: ReadonlyArray<string>
): ((deps: DetectDeps) => string[]) => deps =>
  WINDOWS_INSTALL_DIRS(deps).flatMap(dir => [
    ...exes.map(exe => pathWin32.join(dir, folder, 'bin', exe)),
    pathWin32.join(dir, folder, `${folder}.exe`),
    ...exes.map(exe => pathWin32.join(dir, folder, exe))
  ])

const JETBRAINS_MAC_SCRIPTS = (deps: DetectDeps): string[] => [
  pathPosix.join(deps.home, 'Library', 'Application Support', 'JetBrains', 'Toolbox', 'scripts')
]

const LINUX_EXTRA_BINS = (deps: DetectDeps): string[] => [
  pathPosix.join(deps.home, '.local', 'bin'),
  '/usr/local/bin',
  '/snap/bin',
  '/var/lib/flatpak/exports/bin',
  pathPosix.join(deps.home, '.local', 'share', 'flatpak', 'exports', 'bin')
]

const MAC_EDITOR_BINS = (): string[] => ['/usr/local/bin', '/opt/homebrew/bin']

export const EDITOR_CATALOG: ReadonlyArray<CatalogRow> = [
  {
    id: 'code',
    label: 'Visual Studio Code',
    kind: 'editor',
    win32: {
      commands: ['code'],
      paths: winInstallPaths('Microsoft VS Code', ['Code.exe', 'code.cmd']),
      ownExes: ['Code.exe']
    },
    darwin: { appNames: ['Visual Studio Code'], commands: ['code'], extraDirs: MAC_EDITOR_BINS },
    linux: { commands: ['code'], extraDirs: LINUX_EXTRA_BINS }
  },
  {
    id: 'code-insiders',
    label: 'Visual Studio Code Insiders',
    kind: 'editor',
    win32: {
      commands: ['code-insiders'],
      paths: winInstallPaths('Microsoft VS Code Insiders', ['Code - Insiders.exe', 'code-insiders.cmd']),
      ownExes: ['Code - Insiders.exe']
    },
    darwin: {
      appNames: ['Visual Studio Code - Insiders'],
      commands: ['code-insiders'],
      extraDirs: MAC_EDITOR_BINS
    },
    linux: { commands: ['code-insiders'], extraDirs: LINUX_EXTRA_BINS }
  },
  {
    id: 'cursor',
    label: 'Cursor',
    kind: 'editor',
    win32: {
      commands: ['cursor'],
      paths: winInstallPaths('cursor', ['Cursor.exe', 'cursor.cmd']),
      ownExes: ['Cursor.exe']
    },
    darwin: { appNames: ['Cursor'], commands: ['cursor'], extraDirs: MAC_EDITOR_BINS },
    linux: { commands: ['cursor'], extraDirs: LINUX_EXTRA_BINS }
  },
  {
    id: 'codium',
    label: 'VSCodium',
    kind: 'editor',
    win32: {
      commands: ['codium'],
      paths: winInstallPaths('VSCodium', ['Codium.exe', 'codium.cmd']),
      ownExes: ['Codium.exe']
    },
    darwin: { appNames: ['VSCodium'], commands: ['codium'], extraDirs: MAC_EDITOR_BINS },
    linux: { commands: ['codium'], extraDirs: LINUX_EXTRA_BINS }
  },
  {
    id: 'windsurf',
    label: 'Windsurf',
    kind: 'editor',
    win32: {
      commands: ['windsurf'],
      paths: winInstallPaths('Windsurf', ['Windsurf.exe', 'windsurf.cmd']),
      ownExes: ['Windsurf.exe']
    },
    darwin: { appNames: ['Windsurf'], commands: ['windsurf'], extraDirs: MAC_EDITOR_BINS },
    linux: { commands: ['windsurf'], extraDirs: LINUX_EXTRA_BINS }
  },
  {
    id: 'zed',
    label: 'Zed',
    kind: 'editor',
    win32: { commands: ['zed'], paths: winInstallPaths('Zed', ['zed.exe']), ownExes: ['zed.exe'] },
    darwin: { appNames: ['Zed'], commands: ['zed'], extraDirs: MAC_EDITOR_BINS },
    linux: { commands: ['zed'], extraDirs: LINUX_EXTRA_BINS }
  },
  {
    id: 'sublime',
    label: 'Sublime Text',
    kind: 'editor',
    win32: {
      commands: ['subl', 'sublime_text'],
      paths: winInstallPaths('Sublime Text', ['subl.exe', 'sublime_text.exe']),
      ownExes: ['subl.exe', 'sublime_text.exe']
    },
    darwin: { appNames: ['Sublime Text'], commands: ['subl'], extraDirs: MAC_EDITOR_BINS },
    linux: { commands: ['subl', 'subl3', 'sublime_text'], extraDirs: LINUX_EXTRA_BINS }
  },
  {
    id: 'idea',
    label: 'IntelliJ IDEA',
    kind: 'editor',
    win32: { commands: ['idea', 'idea64'] },
    darwin: { appNames: ['IntelliJ IDEA'], commands: ['idea'], extraDirs: JETBRAINS_MAC_SCRIPTS },
    linux: { commands: ['idea'], extraDirs: LINUX_EXTRA_BINS }
  },
  {
    id: 'webstorm',
    label: 'WebStorm',
    kind: 'editor',
    win32: { commands: ['webstorm', 'webstorm64'] },
    darwin: { appNames: ['WebStorm'], commands: ['webstorm'], extraDirs: JETBRAINS_MAC_SCRIPTS },
    linux: { commands: ['webstorm'], extraDirs: LINUX_EXTRA_BINS }
  },
  {
    id: 'pycharm',
    label: 'PyCharm',
    kind: 'editor',
    win32: { commands: ['pycharm', 'pycharm64'] },
    darwin: { appNames: ['PyCharm'], commands: ['pycharm'], extraDirs: JETBRAINS_MAC_SCRIPTS },
    linux: { commands: ['pycharm'], extraDirs: LINUX_EXTRA_BINS }
  }
]

export const LINUX_FILE_MANAGERS: ReadonlyArray<{
  readonly command: string
  readonly id: string
  readonly label: string
}> = [
  { command: 'nautilus', id: 'files-nautilus', label: 'Files (Nautilus)' },
  { command: 'dolphin', id: 'files-dolphin', label: 'Dolphin' },
  { command: 'thunar', id: 'files-thunar', label: 'Thunar' },
  { command: 'nemo', id: 'files-nemo', label: 'Nemo' },
  { command: 'caja', id: 'files-caja', label: 'Caja' }
]


function macAppBundle(name: string, deps: DetectDeps): string[] {
  return [
    pathPosix.join('/Applications', `${name}.app`),
    pathPosix.join(deps.home, 'Applications', `${name}.app`)
  ]
}

async function probeEditor(
  row: CatalogRow,
  platform: ExternalPlatform,
  deps: DetectDeps
): Promise<DetectedApp | null> {
  const probe: PlatformProbe | undefined =
    platform === 'win32' ? row.win32 : platform === 'darwin' ? row.darwin : row.linux
  if (probe === undefined) return null

  const extraDirs = probe.extraDirs?.(deps) ?? []
  const app: ExternalApp = { id: row.id, label: row.label, kind: 'editor' }

  for (const name of probe.appNames ?? []) {
    for (const bundle of macAppBundle(name, deps)) {
      if (await deps.exists(bundle)) {
        return { app, launch: { kind: 'macOpen', appName: bundle } }
      }
    }
  }

  for (const command of probe.commands ?? []) {
    const resolved = await deps.resolveCommand(command, extraDirs)
    if (resolved === null) continue
    if (!(await pathHitIsOwnLauncher(platform, resolved, probe, deps))) continue
    return { app, launch: winLaunch(platform, resolved) }
  }

  for (const path of probe.paths?.(deps) ?? []) {
    if (await deps.exists(path)) {
      return { app, launch: winLaunch(platform, path) }
    }
  }
  return null
}

export function shimTargetExe(shimPath: string, text: string | null): string | null {
  if (text === null) return null
  const shimDir = pathWin32.dirname(shimPath) + pathWin32.sep
  for (const match of text.matchAll(/"([^"]+)"/g)) {
    const token = match[1]
    if (!token.toLowerCase().endsWith('.exe')) continue
    if (token.toLowerCase().includes('%~dp0')) {
      return pathWin32.resolve(shimDir + token.replace(/%~dp0/gi, ''))
    }
    if (pathWin32.isAbsolute(token)) return pathWin32.resolve(token)
  }
  return null
}

async function pathHitIsOwnLauncher(
  platform: ExternalPlatform,
  resolved: string,
  probe: PlatformProbe,
  deps: DetectDeps
): Promise<boolean> {
  const own = probe.ownExes
  if (platform !== 'win32' || own === undefined || own.length === 0) return true
  const ext = pathWin32.extname(resolved).toLowerCase()
  let target: string | null = null
  if (ext === '.exe' || ext === '.com') target = resolved
  else if (ext === '.cmd' || ext === '.bat') {
    target = shimTargetExe(resolved, await deps.readText(resolved))
  }
  if (target === null) return true
  const fileName = pathWin32.basename(target).toLowerCase()
  return own.some(exe => exe.toLowerCase() === fileName)
}

function winLaunch(
  platform: ExternalPlatform,
  resolved: string
): LaunchSpec {
  if (platform === 'win32' && isWindowsShim(resolved)) {
    return { kind: 'cmdShim', shim: resolved }
  }
  return { kind: 'exec', command: resolved }
}

function isWindowsShim(path: string): boolean {
  const ext = pathWin32.extname(path).toLowerCase()
  return ext === '.cmd' || ext === '.bat'
}

function platformFileManagerRows(
  platform: ExternalPlatform,
  deps: DetectDeps
): Promise<DetectedApp[]> {
  if (platform === 'win32') {
    return Promise.resolve([
      { app: { id: 'files', label: 'Windows Explorer', kind: 'files' }, launch: { kind: 'explorer' } }
    ])
  }
  if (platform === 'darwin') {
    return Promise.resolve([
      { app: { id: 'files', label: 'Finder', kind: 'files' }, launch: { kind: 'macFolder' } }
    ])
  }
  return linuxFileManagers(deps)
}

async function linuxFileManagers(deps: DetectDeps): Promise<DetectedApp[]> {
  const found: DetectedApp[] = []
  for (const fm of LINUX_FILE_MANAGERS) {
    const resolved = await deps.resolveCommand(fm.command, LINUX_EXTRA_BINS(deps))
    if (resolved !== null) {
      found.push({
        app: { id: fm.id, label: fm.label, kind: 'files' },
        launch: { kind: 'exec', command: resolved }
      })
    }
  }
  if (found.length > 0) return found
  const xdg = await deps.resolveCommand('xdg-open', LINUX_EXTRA_BINS(deps))
  if (xdg !== null) {
    found.push({
      app: { id: 'files', label: 'System File Manager', kind: 'files' },
      launch: { kind: 'exec', command: xdg }
    })
  }
  return found
}

export async function detectExternalApps(
  deps: DetectDeps,
  platform: ExternalPlatform
): Promise<DetectedApp[]> {
  const files = await platformFileManagerRows(platform, deps)
  const editors: DetectedApp[] = []
  for (const row of EDITOR_CATALOG) {
    const hit = await probeEditor(row, platform, deps)
    if (hit !== null) editors.push(hit)
  }
  editors.sort((a, b) => a.app.label.localeCompare(b.app.label))
  return [...files, ...editors]
}


export interface CommandRules {
  readonly platform: ExternalPlatform
  readonly env: NodeJS.ProcessEnv
  readonly isFile: (path: string) => Promise<boolean>
  readonly isExecutable: (path: string) => Promise<boolean>
}

export async function findCommand(
  command: string,
  extraDirs: ReadonlyArray<string>,
  rules: CommandRules
): Promise<string | null> {
  const isWin = rules.platform === 'win32'
  const joinPath = isWin ? pathWin32.join : pathPosix.join
  const rawPath = rules.env.PATH ?? rules.env.Path ?? ''
  const dirs = [...rawPath.split(isWin ? ';' : ':').filter(d => d.length > 0), ...extraDirs]
  const pathExts = isWin
    ? (rules.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(e => e.length > 0)
    : []
  const commandHasExeExt = pathExts.some(e => command.toLowerCase().endsWith(e.toLowerCase()))
  const candidatesOf = (base: string): string[] =>
    !isWin
      ? [base]
      : commandHasExeExt
        ? [base]
        : pathExts.map(ext => base + ext.toLowerCase())

  for (const dir of dirs) {
    for (const candidate of candidatesOf(joinPath(dir, command))) {
      if (!(await rules.isFile(candidate))) continue
      if (!isWin && !(await rules.isExecutable(candidate))) continue
      return candidate
    }
  }
  return null
}


export function openDetected(detected: DetectedApp, repoPath: string): Promise<void> {
  const spec = detected.launch
  switch (spec.kind) {
    case 'explorer':
      return launchDetached('explorer.exe', [repoPath])
    case 'exec':
      return launchDetached(spec.command, [repoPath])
    case 'cmdShim':
      return launchDetached('cmd.exe', ['/d', '/s', '/c', `""${spec.shim}" "${repoPath}""`], {
        verbatimArgs: true
      })
    case 'macFolder':
      return runUntilExit('open', [repoPath], 'the Finder')
    case 'macOpen':
      return runUntilExit('open', ['-a', spec.appName, repoPath], detected.app.label)
  }
}

export function launchDetached(
  command: string,
  args: ReadonlyArray<string>,
  options?: { readonly verbatimArgs?: boolean }
): Promise<void> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(command, args, {
      detached: true,
      stdio: 'ignore',
      ...(options?.verbatimArgs === true ? { windowsVerbatimArguments: true } : {})
    })
    child.once('error', rejectPromise)
    child.once('spawn', () => {
      child.unref()
      resolvePromise()
    })
  })
}

function runUntilExit(
  command: string,
  args: ReadonlyArray<string>,
  label: string
): Promise<void> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr?.on('data', (d: Buffer) => {
      stderr = (stderr + d.toString('utf8')).slice(0, 4096)
    })
    child.once('error', rejectPromise)
    child.once('close', code => {
      if (code === 0) {
        resolvePromise()
        return
      }
      const detail = stderr.trim().split(/\r?\n/)[0] ?? ''
      rejectPromise(
        new Error(`Could not open in ${label}${detail.length > 0 ? `: ${detail}` : ''}.`)
      )
    })
  })
}


let cache: DetectedApp[] | null = null

function nodeDeps(): DetectDeps {
  const platform = currentPlatform()
  return {
    env: process.env,
    home: homedir(),
    exists: async path => {
      try {
        await stat(path)
        return true
      } catch {
        return false
      }
    },
    readText: async path => {
      try {
        return await readFile(path, 'utf8')
      } catch {
        return null
      }
    },
    resolveCommand: (command, extraDirs) =>
      findCommand(command, extraDirs, {
        platform,
        env: process.env,
        isFile: async path => {
          try {
            return (await stat(path)).isFile()
          } catch {
            return false
          }
        },
        isExecutable: async path => {
          try {
            await access(path, fsConstants.X_OK)
            return true
          } catch {
            return false
          }
        }
      })
  }
}

function currentPlatform(): ExternalPlatform {
  return process.platform === 'win32' || process.platform === 'darwin'
    ? process.platform
    : 'linux'
}

export async function getDetectedApps(refresh: boolean): Promise<DetectedApp[]> {
  if (!refresh && cache !== null) return cache
  const detected = await detectExternalApps(nodeDeps(), currentPlatform())
  // GD's integrations preference: a custom editor path wins the Open-with list.
  // Best-effort: without electron's app (tests) or a broken store, fall back
  // to the detected list alone.
  let custom = ''
  try {
    custom = (await getPublicSettings()).customEditorPath.trim()
  } catch {
    custom = ''
  }
  cache =
    custom.length > 0
      ? [
          {
            app: { id: 'custom-editor', label: 'Custom editor', kind: 'editor' },
            launch: { kind: 'exec', command: custom }
          },
          ...detected
        ]
      : detected
  return cache
}

export async function openRepoInApp(repoPath: string, appId: string): Promise<void> {
  const detected = (await getDetectedApps(false)).find(a => a.app.id === appId)
  if (detected === undefined) {
    throw new Error('That application is not available on this machine.')
  }
  try {
    if (!(await stat(repoPath)).isDirectory()) throw new Error('not a directory')
  } catch {
    throw new Error(`${repoPath} does not exist on disk any more.`)
  }
  await openDetected(detected, repoPath)
}

export function resetDetectedAppsCache(): void {
  cache = null
}
