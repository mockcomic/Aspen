import { randomUUID } from 'crypto'
import { constants as fsConstants } from 'fs'
import { access, stat } from 'fs/promises'
import { win32 as pathWin32 } from 'path'
import type { TerminalSessionInfo } from '../shared/models'
import { TERMINAL_EXIT_CHANNEL, TERMINAL_OUTPUT_CHANNEL } from '../shared/ipc'
import { findCommand, type CommandRules, type ExternalPlatform } from './external-apps'
import { getPublicSettings } from './settings'
import { verifyRepository } from './git/sync'
import { getMainWindow } from './windows'
import type { TerminalShellDialect } from '../shared/shell-scripts'

export interface ShellDeps {
  readonly platform: ExternalPlatform
  readonly env: NodeJS.ProcessEnv
  readonly resolveCommand: (command: string) => Promise<string | null>
  readonly exists: (path: string) => Promise<boolean>

  readonly preferredShell?: string | null
}

export interface ChosenShell {
  readonly file: string
  readonly label: string
}

const WIN_POWERSHELL_FALLBACK = (env: NodeJS.ProcessEnv): string =>
  pathWin32.join(
    env.SystemRoot ?? 'C:\\WINDOWS',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe'
  )

export async function selectShell(deps: ShellDeps): Promise<ChosenShell> {
  const preferred = deps.preferredShell
  if (preferred !== undefined && preferred !== null && preferred.length > 0) {
    if (await deps.exists(preferred)) {
      const norm = preferred.replace(/\\/g, '/')
      return {
        file: preferred,
        label: norm.slice(norm.lastIndexOf('/') + 1)
      }
    }
  }
  if (deps.platform === 'win32') {
    const pwsh = await deps.resolveCommand('pwsh')
    if (pwsh !== null) return { file: pwsh, label: 'PowerShell 7' }
    const powershell = await deps.resolveCommand('powershell')
    if (powershell !== null) return { file: powershell, label: 'Windows PowerShell' }
    const fallback = WIN_POWERSHELL_FALLBACK(deps.env)
    if (await deps.exists(fallback)) return { file: fallback, label: 'Windows PowerShell' }
    return { file: deps.env.ComSpec ?? 'cmd.exe', label: 'Command Prompt' }
  }
  const ordered: ReadonlyArray<string> =
    deps.platform === 'darwin' ? ['/bin/zsh', '/bin/bash', '/bin/sh'] : ['/bin/bash', '/bin/sh']
  const userShell = deps.env.SHELL
  if (userShell !== undefined && userShell.length > 0 && (await deps.exists(userShell))) {
    return { file: userShell, label: userShell.slice(userShell.lastIndexOf('/') + 1) }
  }
  for (const path of ordered.slice(0, -1)) {
    if (await deps.exists(path)) {
      return { file: path, label: path.slice(path.lastIndexOf('/') + 1) }
    }
  }
  const last = ordered[ordered.length - 1]
  return { file: last, label: last.slice(last.lastIndexOf('/') + 1) }
}

export async function chosenTerminalShell(): Promise<ChosenShell> {
  return selectShell(await nodeShellDeps())
}

export function shellDialectOf(shell: ChosenShell): TerminalShellDialect {
  const normalized = shell.file.replace(/\\/g, '/')
  const name = normalized.slice(normalized.lastIndexOf('/') + 1).toLowerCase()
  if (name === 'cmd.exe') return 'cmd'
  if (name === 'pwsh.exe' || name === 'powershell.exe') return 'powershell'
  return 'posix'
}

export interface PtyProcess {
  readonly onData: (callback: (data: string) => void) => void
  readonly onExit: (callback: (exitCode: number) => void) => void
  write: (data: string) => void
  resize: (cols: number, rows: number) => void
  kill: () => void
}

export interface PtyHost {
  spawn(options: {
    readonly file: string
    readonly cwd: string
    readonly env: Readonly<Record<string, string>>
    readonly cols: number
    readonly rows: number
  }): PtyProcess
}

function nodePtyHost(): PtyHost {
  const pty = require('node-pty') as typeof import('node-pty')
  return {
    spawn: ({ file, cwd, env, cols, rows }) => {
      const proc = pty.spawn(file, process.platform === 'win32' ? [] : ['-l'], {
        name: 'xterm-256color',
        cols,
        rows,
        cwd,
        env: env as Record<string, string>
      })
      return {
        onData: callback => proc.onData(callback),
        onExit: callback => proc.onExit(e => callback(e.exitCode)),
        write: data => proc.write(data),
        resize: (nextCols, nextRows) => proc.resize(nextCols, nextRows),
        kill: () => proc.kill()
      }
    }
  }
}

const TERMINAL_ENV: Readonly<Record<string, string>> = {
  TERM: 'xterm-256color',
  GITDESK_TERMINAL: '1'
}

const MAX_WRITE_BYTES = 256 * 1024

interface LiveSession {
  readonly proc: PtyProcess
  readonly repoPath: string
  readonly shellLabel: string
  readonly slot: number
}

export class TerminalManager {
  private readonly sessions = new Map<string, LiveSession>()
  private readonly bySlot = new Map<string, string>()
  private readonly host: PtyHost
  private readonly chooseShell: () => Promise<ChosenShell>

  constructor(
    host: PtyHost,
    private readonly send: (channel: string, id: string, payload: string | number) => void,
    chooseShell?: () => Promise<ChosenShell>
  ) {
    this.host = host
    this.chooseShell = chooseShell ?? (async () =>
      selectShell(await nodeShellDeps()))
  }

  private static slotKey(repoPath: string, slot: number): string {
    return `${repoPath}\u0000${slot}`
  }

  async start(repoPath: string, cols: number, rows: number): Promise<TerminalSessionInfo> {
    const shell = await this.chooseShell()
    const env: Record<string, string> = {}
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined) env[key] = value
    }
    const id = randomUUID()
    const proc = this.host.spawn({
      file: shell.file,
      cwd: repoPath,
      env: { ...env, ...TERMINAL_ENV },
      cols: clampSize(cols),
      rows: clampSize(rows)
    })
    this.sessions.set(id, { proc, repoPath, shellLabel: shell.label, slot: -1 })
    proc.onData(data => {
      if (this.sessions.has(id)) this.send(TERMINAL_OUTPUT_CHANNEL, id, data)
    })
    proc.onExit(exitCode => {
      if (this.sessions.delete(id)) this.send(TERMINAL_EXIT_CHANNEL, id, exitCode)
    })
    return { id, shellLabel: shell.label, fresh: true }
  }

  async attach(repoPath: string, cols: number, rows: number, slot: number): Promise<TerminalSessionInfo> {
    const existing = this.bySlot.get(TerminalManager.slotKey(repoPath, slot))
    if (existing !== undefined) {
      const live = this.sessions.get(existing)
      if (live !== undefined) return { id: existing, shellLabel: live.shellLabel, fresh: false }
    }
    const shell = await this.chooseShell()
    const env: Record<string, string> = {}
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined) env[key] = value
    }
    const id = randomUUID()
    const proc = this.host.spawn({
      file: shell.file,
      cwd: repoPath,
      env: { ...env, ...TERMINAL_ENV },
      cols: clampSize(cols),
      rows: clampSize(rows)
    })
    const key = TerminalManager.slotKey(repoPath, slot)
    this.sessions.set(id, { proc, repoPath, shellLabel: shell.label, slot })
    this.bySlot.set(key, id)
    proc.onData(data => {
      if (this.sessions.has(id)) this.send(TERMINAL_OUTPUT_CHANNEL, id, data)
    })
    proc.onExit(exitCode => {
      if (this.sessions.delete(id)) {
        if (this.bySlot.get(key) === id) this.bySlot.delete(key)
        this.send(TERMINAL_EXIT_CHANNEL, id, exitCode)
      }
    })
    return { id, shellLabel: shell.label, fresh: true }
  }

  liveForRepo(repoPath: string): ReadonlyArray<string> {
    const ids: string[] = []
    for (const [id, session] of this.sessions) {
      if (session.repoPath === repoPath) ids.push(id)
    }
    return ids
  }

  write(id: string, data: string): void {
    const session = this.sessions.get(id)
    if (session === undefined) return
    const safe = data.length > MAX_WRITE_BYTES ? data.slice(0, MAX_WRITE_BYTES) : data
    session.proc.write(safe)
  }

  resize(id: string, cols: number, rows: number): void {
    this.sessions.get(id)?.proc.resize(clampSize(cols), clampSize(rows))
  }

  kill(id: string): void {
    const session = this.sessions.get(id)
    if (session === undefined) return
    this.sessions.delete(id)
    this.bySlot.delete(TerminalManager.slotKey(session.repoPath, session.slot))
    session.proc.kill()
  }

  killAll(): void {
    for (const id of [...this.sessions.keys()]) this.kill(id)
  }
}

function clampSize(value: number): number {
  return Math.min(1000, Math.max(1, Math.round(value)))
}

let host: PtyHost | null = null

function liveHost(): PtyHost {
  if (host === null) host = nodePtyHost()
  return host
}

function push(channel: string, id: string, payload: string | number): void {
  getMainWindow()?.webContents.send(channel, id, payload)
}

export const terminalManager = new TerminalManager(liveHostThunk(), push)

function liveHostThunk(): PtyHost {
  return { spawn: options => liveHost().spawn(options) }
}

async function nodeShellDeps(): Promise<ShellDeps> {
  const platform: ExternalPlatform =
    process.platform === 'win32' || process.platform === 'darwin' ? process.platform : 'linux'
  const rules: CommandRules = {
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
  }
  return {
    platform,
    env: process.env,
    preferredShell: (await getPublicSettings()).terminalShell,
    resolveCommand: command => findCommand(command, [], rules),
    exists: async path => {
      try {
        await stat(path)
        return true
      } catch {
        return false
      }
    }
  }
}

export async function terminalStart(
  repoPath: string,
  cols: number,
  rows: number
): Promise<TerminalSessionInfo> {
  await validateRepoForTerminal(repoPath)
  return terminalManager.start(repoPath, cols, rows)
}

export async function terminalAttach(
  repoPath: string,
  cols: number,
  rows: number,
  slot: number
): Promise<TerminalSessionInfo> {
  await validateRepoForTerminal(repoPath)
  return terminalManager.attach(repoPath, cols, rows, slot)
}

async function validateRepoForTerminal(repoPath: string): Promise<void> {
  await verifyRepository(repoPath)
  try {
    if (!(await stat(repoPath)).isDirectory()) throw new Error('not a directory')
  } catch {
    throw new Error(`${repoPath} does not exist on disk any more.`)
  }
}
