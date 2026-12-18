import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { REPOS_CHANGED_CHANNEL } from '../src/shared/ipc'
import { shimBatchContent, shimShContent } from '../src/shared/cli-shim'

const m = vi.hoisted(() => ({
  verifyRepository: vi.fn(),
  suggestedCloneDirectory: vi.fn(),
  cloneRepository: vi.fn(),
  addRepository: vi.fn(),
  getPublicSettings: vi.fn(),
  getMainWindow: vi.fn(),
  execGit: vi.fn(),
  logDiagnostics: vi.fn(),
  spawnSync: vi.fn(),
  execFile: vi.fn(),
  send: vi.fn(),
  notifications: [] as Array<{ title: string; body: string }>,
  shown: [] as Array<{ title: string; body: string }>,
  userData: ''
}))

vi.mock('electron', () => ({
  app: {
    getPath: (name: string) =>
      name === 'home' ? join(m.userData, 'home') : m.userData,
    on: vi.fn(),
    getName: () => 'Aspen',
    getVersion: () => '0.0.0-test'
  },
  Notification: class {
    public title: string
    public body: string
    constructor(opts: { title: string; body: string }) {
      this.title = opts.title
      this.body = opts.body
      m.notifications.push(this)
    }
    show(): void {
      m.shown.push(this)
    }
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

vi.mock('../src/main/git/sync', () => ({
  verifyRepository: m.verifyRepository,
  suggestedCloneDirectory: m.suggestedCloneDirectory,
  cloneRepository: m.cloneRepository,
  getRemoteUrl: vi.fn(async () => null)
}))

vi.mock('../src/main/settings', () => ({
  addRepository: m.addRepository,
  getPublicSettings: m.getPublicSettings
}))

vi.mock('../src/main/windows', () => ({
  getMainWindow: m.getMainWindow,
  applyTheme: vi.fn(),
  isTrustedSender: () => true
}))

vi.mock('../src/main/git/exec', () => ({
  execGit: m.execGit
}))

vi.mock('../src/main/diagnostics', () => ({
  logDiagnostics: m.logDiagnostics
}))

vi.mock('child_process', () => ({
  spawnSync: m.spawnSync,
  execFile: m.execFile
}))

import { handleCliCommand } from '../src/main/cli'
import { installCliShim, shimDir, uninstallCliShim } from '../src/main/cli-shim-install'
import { openInCopilotApp, resolveCopilotApp } from '../src/main/copilot-app'
import { migrateFromGitDesk } from '../src/main/migrate'

const roots: string[] = []
const envBackup: Record<string, string | undefined> = {}

function tempRoot(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  roots.push(dir)
  m.userData = dir
  return dir
}

beforeEach(() => {
  for (const key of ['LOCALAPPDATA', 'ProgramFiles']) {
    envBackup[key] = process.env[key]
  }
  m.notifications.length = 0
  m.shown.length = 0
})

afterEach(() => {
  vi.restoreAllMocks()
  m.verifyRepository.mockReset()
  m.suggestedCloneDirectory.mockReset()
  m.cloneRepository.mockReset()
  m.addRepository.mockReset()
  m.getPublicSettings.mockReset()
  m.getMainWindow.mockReset()
  m.execGit.mockReset()
  m.logDiagnostics.mockReset()
  m.spawnSync.mockReset()
  m.execFile.mockReset()
  m.send.mockReset()
  for (const key of ['LOCALAPPDATA', 'ProgramFiles']) {
    if (envBackup[key] === undefined) delete process.env[key]
    else process.env[key] = envBackup[key]
  }
})

afterAll(() => {
  for (const dir of roots) rmSync(dir, { recursive: true, force: true })
})

describe('handleCliCommand — open', () => {
  it('verifies, registers and broadcasts the repository', async () => {
    tempRoot('aspen-cli-')
    m.verifyRepository.mockResolvedValue(undefined)
    const repo = { id: 'r1', path: 'C:\\repos\\demo', name: 'demo' }
    m.addRepository.mockResolvedValue(repo)
    m.getMainWindow.mockReturnValue({ webContents: { send: m.send } })
    await handleCliCommand({ kind: 'open', path: 'C:\\repos\\demo' })
    expect(m.verifyRepository).toHaveBeenCalledWith('C:\\repos\\demo')
    expect(m.addRepository).toHaveBeenCalledWith('C:\\repos\\demo')
    expect(m.send).toHaveBeenCalledWith(REPOS_CHANGED_CHANNEL, {
      added: [repo],
      removed: []
    })
    expect(m.shown).toHaveLength(0)
  })

  it('stays quiet when there is no main window', async () => {
    tempRoot('aspen-cli-')
    m.verifyRepository.mockResolvedValue(undefined)
    m.addRepository.mockResolvedValue({ id: 'r1', path: '/p', name: 'p' })
    m.getMainWindow.mockReturnValue(null)
    await handleCliCommand({ kind: 'open', path: '/p' })
    expect(m.send).not.toHaveBeenCalled()
  })

  it('notifies and logs when the open fails', async () => {
    tempRoot('aspen-cli-')
    m.verifyRepository.mockRejectedValue(new Error('not a repo'))
    await handleCliCommand({ kind: 'open', path: '/p' })
    expect(m.logDiagnostics).toHaveBeenCalledWith('cli open /p: Error: not a repo')
    expect(m.shown).toHaveLength(1)
    expect(m.shown[0].title).toBe('Aspen — open failed')
    expect(m.shown[0].body).toBe('not a repo')
  })
})

describe('handleCliCommand — clone', () => {
  it('clones, registers and announces without a branch', async () => {
    const dir = tempRoot('aspen-cli-')
    m.suggestedCloneDirectory.mockReturnValue('repo')
    const dest = join(dir, 'home', 'repo')
    m.cloneRepository.mockResolvedValue(dest)
    const repo = { id: 'r1', path: dest, name: 'repo' }
    m.addRepository.mockResolvedValue(repo)
    m.getMainWindow.mockReturnValue({ webContents: { send: m.send } })
    await handleCliCommand({
      kind: 'clone',
      url: 'https://github.com/o/repo.git',
      branch: null
    })
    expect(m.cloneRepository).toHaveBeenCalledWith(
      'https://github.com/o/repo.git',
      join(dir, 'home'),
      'repo'
    )
    expect(m.execGit).not.toHaveBeenCalled()
    expect(m.send).toHaveBeenCalledWith(REPOS_CHANGED_CHANNEL, {
      added: [repo],
      removed: []
    })
    const last = m.shown[m.shown.length - 1]
    expect(last.title).toBe('Aspen')
    expect(last.body).toBe(`Cloned repo into ${dest}.`)
  })

  it('checks out a requested branch after cloning', async () => {
    const dir = tempRoot('aspen-cli-')
    const dest = join(dir, 'home', 'repo')
    m.suggestedCloneDirectory.mockReturnValue('repo')
    m.cloneRepository.mockResolvedValue(dest)
    m.execGit.mockResolvedValue({ stdout: '', stderr: '', exitCode: 0 })
    m.addRepository.mockResolvedValue({ id: 'r1', path: dest, name: 'repo' })
    m.getMainWindow.mockReturnValue({ webContents: { send: m.send } })
    await handleCliCommand({
      kind: 'clone',
      url: 'https://github.com/o/repo.git',
      branch: 'dev'
    })
    expect(m.execGit).toHaveBeenCalledWith(['checkout', 'dev'], {
      cwd: dest,
      timeoutMs: 60_000
    })
  })

  it('survives a failed branch checkout', async () => {
    const dir = tempRoot('aspen-cli-')
    const dest = join(dir, 'home', 'repo')
    m.suggestedCloneDirectory.mockReturnValue('repo')
    m.cloneRepository.mockResolvedValue(dest)
    m.execGit.mockRejectedValue(new Error('no such branch'))
    const repo = { id: 'r1', path: dest, name: 'repo' }
    m.addRepository.mockResolvedValue(repo)
    m.getMainWindow.mockReturnValue({ webContents: { send: m.send } })
    await handleCliCommand({
      kind: 'clone',
      url: 'https://github.com/o/repo.git',
      branch: 'dev'
    })
    expect(m.logDiagnostics).toHaveBeenCalledWith(
      'cli clone checkout dev: Error: no such branch'
    )
    expect(m.addRepository).toHaveBeenCalledWith(dest)
  })

  it('notifies and logs when the clone fails', async () => {
    tempRoot('aspen-cli-')
    m.suggestedCloneDirectory.mockReturnValue('repo')
    m.cloneRepository.mockRejectedValue(new Error('network down'))
    await handleCliCommand({
      kind: 'clone',
      url: 'https://github.com/o/repo.git',
      branch: null
    })
    expect(m.logDiagnostics).toHaveBeenCalledWith(
      'cli clone https://github.com/o/repo.git: Error: network down'
    )
    const failed = m.shown.find(n => n.title === 'Aspen — clone failed')
    expect(failed?.body).toBe('network down')
  })
})

describe('cli shim install', () => {
  it('writes both shims and updates the user Path on Windows', () => {
    const dir = tempRoot('aspen-shim-')
    m.spawnSync.mockReturnValue({ status: 0 })
    const result = installCliShim()
    expect(result.dir).toBe(shimDir())
    expect(result.dir).toBe(join(dir, 'bin'))
    expect(readFileSync(join(result.dir, 'github.bat'), 'utf8')).toBe(
      shimBatchContent(process.execPath)
    )
    expect(readFileSync(join(result.dir, 'github'), 'utf8')).toBe(
      shimShContent(process.execPath)
    )
    if (process.platform === 'win32') {
      expect(result.pathUpdated).toBe(true)
      expect(m.spawnSync).toHaveBeenCalledWith(
        'powershell.exe',
        expect.arrayContaining([expect.stringContaining("GetEnvironmentVariable('Path'")]),
        expect.objectContaining({ timeout: 10_000 })
      )
    } else {
      expect(result.pathUpdated).toBe(false)
      expect(m.spawnSync).not.toHaveBeenCalled()
    }
  })

  it('reports a failed Path update', () => {
    tempRoot('aspen-shim-')
    m.spawnSync.mockReturnValue({ status: 1 })
    const result = installCliShim()
    if (process.platform === 'win32') expect(result.pathUpdated).toBe(false)
  })

  it('removes the shims on uninstall', () => {
    const dir = tempRoot('aspen-shim-')
    m.spawnSync.mockReturnValue({ status: 0 })
    const installed = installCliShim()
    expect(existsSync(join(installed.dir, 'github.bat'))).toBe(true)
    const removed = uninstallCliShim()
    expect(existsSync(join(removed.dir, 'github.bat'))).toBe(false)
    expect(existsSync(join(removed.dir, 'github'))).toBe(false)
    expect(removed.dir).toBe(join(dir, 'bin'))
  })
})

describe('copilot app resolution', () => {
  it('uses the configured executable when it exists', async () => {
    const dir = tempRoot('aspen-copilot-')
    const exe = join(dir, 'GitHub Copilot.exe')
    writeFileSync(exe, 'x', 'utf8')
    m.getPublicSettings.mockResolvedValue({ copilotAppPath: `  ${exe}  ` })
    expect(await resolveCopilotApp()).toBe(exe)
  })

  it('falls back to the Windows install candidates', async () => {
    const dir = tempRoot('aspen-copilot-')
    process.env.LOCALAPPDATA = join(dir, 'local')
    process.env.ProgramFiles = join(dir, 'pf')
    mkdirSync(join(dir, 'local', 'Programs', 'GitHub Copilot'), { recursive: true })
    const candidate = join(dir, 'local', 'Programs', 'GitHub Copilot', 'GitHub Copilot.exe')
    writeFileSync(candidate, 'x', 'utf8')
    m.getPublicSettings.mockResolvedValue({ copilotAppPath: '' })
    const resolved = await resolveCopilotApp()
    if (process.platform === 'win32') expect(resolved).toBe(candidate)
    else expect(resolved).toBeNull()
  })

  it('returns null when nothing is installed', async () => {
    const dir = tempRoot('aspen-copilot-')
    process.env.LOCALAPPDATA = join(dir, 'local')
    process.env.ProgramFiles = join(dir, 'pf')
    m.getPublicSettings.mockResolvedValue({ copilotAppPath: 'relative.exe' })
    expect(await resolveCopilotApp()).toBeNull()
  })

  it('launches the app with the repository path', async () => {
    const dir = tempRoot('aspen-copilot-')
    const exe = join(dir, 'GitHub Copilot.exe')
    writeFileSync(exe, 'x', 'utf8')
    m.getPublicSettings.mockResolvedValue({ copilotAppPath: exe })
    m.execFile.mockImplementation(
      (_exe: string, _args: string[], _opts: unknown, cb: (err: Error | null) => void) => {
        cb(null)
        return undefined as never
      }
    )
    const result = await openInCopilotApp(join(dir, 'repos', 'demo'))
    expect(result).toEqual({ kind: 'opened' })
    expect(m.execFile).toHaveBeenCalledWith(
      exe,
      ['open', join(dir, 'repos', 'demo')],
      { timeout: 30_000, windowsHide: true },
      expect.any(Function)
    )
  })

  it('refuses a repository path with no separator', async () => {
    const dir = tempRoot('aspen-copilot-')
    const exe = join(dir, 'GitHub Copilot.exe')
    writeFileSync(exe, 'x', 'utf8')
    m.getPublicSettings.mockResolvedValue({ copilotAppPath: exe })
    expect(await openInCopilotApp('demo')).toEqual({
      kind: 'launch-failed',
      message: 'The repository path must be absolute.'
    })
    expect(m.execFile).not.toHaveBeenCalled()
  })

  it('maps launch errors onto the result kinds', async () => {
    const dir = tempRoot('aspen-copilot-')
    const exe = join(dir, 'GitHub Copilot.exe')
    writeFileSync(exe, 'x', 'utf8')
    m.getPublicSettings.mockResolvedValue({ copilotAppPath: exe })
    const enoent = Object.assign(new Error('spawn missing'), { code: 'ENOENT' })
    m.execFile.mockImplementation(
      (_exe: string, _args: string[], _opts: unknown, cb: (err: Error | null) => void) => {
        cb(enoent)
        return undefined as never
      }
    )
    expect(await openInCopilotApp(join(dir, 'demo'))).toEqual({ kind: 'not-found' })
    m.execFile.mockImplementation(
      (_exe: string, _args: string[], _opts: unknown, cb: (err: Error | null) => void) => {
        cb(new Error('boom'))
        return undefined as never
      }
    )
    const failed = await openInCopilotApp(join(dir, 'demo'))
    expect(failed.kind).toBe('launch-failed')
    expect(failed.kind === 'launch-failed' && failed.message).toContain('boom')
  })

  it('reports not-found when no executable can be resolved', async () => {
    const dir = tempRoot('aspen-copilot-')
    process.env.LOCALAPPDATA = join(dir, 'local')
    process.env.ProgramFiles = join(dir, 'pf')
    m.getPublicSettings.mockResolvedValue({ copilotAppPath: '' })
    expect(await openInCopilotApp(join(dir, 'demo'))).toEqual({ kind: 'not-found' })
  })
})

describe('migrateFromGitDesk', () => {
  it('copies renamed legacy files and skips existing targets', async () => {
    const base = mkdtempSync(join(tmpdir(), 'aspen-migrate-'))
    roots.push(base)
    const to = join(base, 'app', 'userData')
    m.userData = to
    const legacy = join(dirname(to), 'GitDesk')
    mkdirSync(join(legacy, 'nested'), { recursive: true })
    writeFileSync(join(legacy, 'gitdesk-settings.json'), 'A', 'utf8')
    writeFileSync(join(legacy, 'gitdesk-accounts.json'), 'B', 'utf8')
    writeFileSync(join(legacy, 'gitdesk-crash.log'), 'C', 'utf8')
    writeFileSync(join(legacy, 'notes.txt'), 'D', 'utf8')
    writeFileSync(join(legacy, 'nested', 'inner.txt'), 'E', 'utf8')
    mkdirSync(to, { recursive: true })
    writeFileSync(join(to, 'aspen-settings.json'), 'PRE', 'utf8')
    const copied = await migrateFromGitDesk()
    expect(copied).toBe(4)
    expect(readFileSync(join(to, 'aspen-accounts.json'), 'utf8')).toBe('B')
    expect(readFileSync(join(to, 'aspen-crash.log'), 'utf8')).toBe('C')
    expect(readFileSync(join(to, 'notes.txt'), 'utf8')).toBe('D')
    expect(readFileSync(join(to, 'nested', 'inner.txt'), 'utf8')).toBe('E')
    expect(readFileSync(join(to, 'aspen-settings.json'), 'utf8')).toBe('PRE')
  })

  it('returns zero when there is no legacy folder', async () => {
    const base = mkdtempSync(join(tmpdir(), 'aspen-migrate-'))
    roots.push(base)
    m.userData = join(base, 'app', 'userData')
    expect(await migrateFromGitDesk()).toBe(0)
  })
})