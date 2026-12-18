import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UPDATE_STATE_CHANNEL } from '../src/shared/ipc'
import type { SanitizedRelease } from '../src/shared/updates'

const m = vi.hoisted(() => ({
  isPackaged: true,
  getVersion: vi.fn(() => '0.3.7'),
  getPath: vi.fn(),
  quit: vi.fn(),
  getMainWindow: vi.fn(),
  listAccounts: vi.fn(),
  getAccountToken: vi.fn(),
  isAutoUpdateChecksEnabled: vi.fn(),
  check: vi.fn(),
  configure: vi.fn(),
  download: vi.fn(),
  runInstaller: vi.fn(),
  snapshot: vi.fn(),
  send: vi.fn()
}))

vi.mock('electron', () => ({
  app: {
    get isPackaged(): boolean {
      return m.isPackaged
    },
    getVersion: m.getVersion,
    getPath: m.getPath,
    quit: m.quit,
    on: vi.fn(),
    getName: () => 'Aspen'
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

vi.mock('../src/main/accounts', () => ({
  listAccounts: m.listAccounts,
  getAccountToken: m.getAccountToken
}))

vi.mock('../src/main/settings', () => ({
  isAutoUpdateChecksEnabled: m.isAutoUpdateChecksEnabled
}))

vi.mock('../src/main/update-core', () => ({
  check: m.check,
  configure: m.configure,
  download: m.download,
  runInstaller: m.runInstaller,
  snapshot: m.snapshot
}))

type UpdatesModule = typeof import('../src/main/updates')

async function freshUpdates(): Promise<UpdatesModule> {
  vi.resetModules()
  return await import('../src/main/updates')
}

function githubAccount(): { provider: string; apiBase: string; login: string } {
  return { provider: 'github', apiBase: 'https://api.github.com', login: 'octo' }
}

function releaseFixture(overrides: Partial<SanitizedRelease> = {}): SanitizedRelease {
  return {
    tag: 'v1.2.0',
    version: { major: 1, minor: 2, patch: 0 },
    versionLabel: '1.2.0',
    url: 'https://github.com/mockcomic/Aspen/releases/tag/v1.2.0',
    name: 'v1.2.0',
    publishedAt: '2026-01-01T00:00:00Z',
    draft: false,
    prerelease: false,
    assets: [
      {
        name: 'Aspen-1.2.0-setup.exe',
        url: 'https://github.com/mockcomic/Aspen/releases/download/v1.2.0/Aspen-1.2.0-setup.exe',
        size: 100,
        sha256: 'a'.repeat(64)
      }
    ],
    manifestPair: 'none',
    notes: 'release notes',
    authenticated: true,
    authReason: null,
    ...overrides
  }
}

function phases(): string[] {
  return m.send.mock.calls
    .filter(call => call[0] === UPDATE_STATE_CHANNEL)
    .map(call => (call[1] as { phase: string }).phase)
}

beforeEach(() => {
  m.isPackaged = true
  m.getVersion.mockReturnValue('0.3.7')
  m.getPath.mockImplementation((name: string) =>
    name === 'exe' ? 'C:\\Program Files\\Aspen\\Aspen.exe'
      : name === 'downloads' ? 'C:\\Users\\me\\Downloads'
        : 'C:\\Users\\me\\AppData\\Roaming\\Aspen'
  )
  m.quit.mockReset()
  m.getMainWindow.mockReset()
  m.getMainWindow.mockReturnValue({ webContents: { send: m.send } })
  m.listAccounts.mockReset()
  m.listAccounts.mockResolvedValue([])
  m.getAccountToken.mockReset()
  m.isAutoUpdateChecksEnabled.mockReset()
  m.isAutoUpdateChecksEnabled.mockResolvedValue(true)
  m.check.mockReset()
  m.check.mockResolvedValue({ status: 'up-to-date' })
  m.configure.mockReset()
  m.download.mockReset()
  m.runInstaller.mockReset()
  m.snapshot.mockReset()
  m.send.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
  delete process.env.PORTABLE_EXECUTABLE_DIR
})

describe('canSelfUpdate', () => {
  it('requires a packaged, non-portable Windows build', async () => {
    const updates = await freshUpdates()
    expect(updates.canSelfUpdate()).toBe(true)
    process.env.PORTABLE_EXECUTABLE_DIR = 'C:\\portable'
    expect(updates.canSelfUpdate()).toBe(false)
    delete process.env.PORTABLE_EXECUTABLE_DIR
    m.isPackaged = false
    expect(updates.canSelfUpdate()).toBe(false)
  })
})

describe('checkForUpdates', () => {
  it('offers an available release with github auth headers', async () => {
    const updates = await freshUpdates()
    m.listAccounts.mockResolvedValue([githubAccount()])
    m.getAccountToken.mockResolvedValue('tok')
    m.check.mockResolvedValue({ status: 'available', kind: 'version' })
    m.snapshot.mockReturnValue({
      verdict: { status: 'available', kind: 'version' },
      release: releaseFixture()
    })
    const result = await updates.checkForUpdates(true)
    expect(result).toMatchObject({
      status: 'available',
      version: '1.2.0',
      kind: 'version',
      releaseSeen: true,
      releaseUrl: 'https://github.com/mockcomic/Aspen/releases/tag/v1.2.0'
    })
    expect(m.check).toHaveBeenCalledWith({
      appVersion: '0.3.7',
      appPublishMs: expect.any(Number),
      headers: { Authorization: 'Bearer tok' }
    })
    const states = m.send.mock.calls.filter(call => call[0] === UPDATE_STATE_CHANNEL)
    expect(states[0][1]).toMatchObject({ phase: 'checking' })
    const available = states.find(call => (call[1] as { phase: string }).phase === 'available')
    expect(available?.[1]).toMatchObject({
      phase: 'available',
      version: '1.2.0',
      kind: 'version',
      authenticated: true,
      canInstall: true
    })
  })

  it('reports up-to-date without an offer', async () => {
    const updates = await freshUpdates()
    m.snapshot.mockReturnValue({
      verdict: { status: 'up-to-date' },
      release: releaseFixture()
    })
    const result = await updates.checkForUpdates(true)
    expect(result.status).toBe('up-to-date')
    expect(result.releaseSeen).toBe(true)
    expect(phases()).toContain('up-to-date')
    expect(phases()).not.toContain('available')
  })

  it('reports the no-releases error only for manual checks', async () => {
    const updates = await freshUpdates()
    m.snapshot.mockReturnValue({ verdict: { status: 'none' }, release: null })
    const manual = await updates.checkForUpdates(true)
    expect(manual).toMatchObject({ status: 'error', releaseSeen: false })
    expect(manual.error).toContain('no published releases')
    expect(phases()).toContain('error')

    m.send.mockReset()
    m.snapshot.mockReturnValue({ verdict: { status: 'none' }, release: null })
    const updates2 = await freshUpdates()
    const quiet = await updates2.checkForUpdates(false)
    expect(quiet.status).toBe('error')
    expect(phases()).not.toContain('error')
  })

  it('surfaces a check failure', async () => {
    const updates = await freshUpdates()
    m.check.mockResolvedValue({ status: 'error', error: 'boom' })
    m.snapshot.mockReturnValue({ verdict: { status: 'none' }, release: null })
    const result = await updates.checkForUpdates(true)
    expect(result).toMatchObject({ status: 'error', error: 'boom' })
    expect(phases()).toContain('error')
  })

  it('falls back to anonymous headers when no github account answers', async () => {
    const updates = await freshUpdates()
    m.listAccounts.mockRejectedValue(new Error('store broken'))
    m.snapshot.mockReturnValue({ verdict: { status: 'up-to-date' }, release: null })
    await updates.checkForUpdates(true)
    expect(m.check).toHaveBeenCalledWith({
      appVersion: '0.3.7',
      appPublishMs: expect.any(Number),
      headers: {}
    })
  })
})

describe('downloadApprovedUpdate', () => {
  it('refuses when the build cannot self-update', async () => {
    m.isPackaged = false
    const updates = await freshUpdates()
    await expect(updates.downloadApprovedUpdate()).rejects.toThrow(/cannot self-update/)
  })

  it('refuses before an update was offered', async () => {
    const updates = await freshUpdates()
    m.snapshot.mockReturnValue({ verdict: { status: 'none' }, release: null })
    await expect(updates.downloadApprovedUpdate()).rejects.toThrow(/No update is available/)
  })

  it('refuses an unauthenticated release and names the reason', async () => {
    const updates = await freshUpdates()
    m.listAccounts.mockResolvedValue([githubAccount()])
    m.getAccountToken.mockResolvedValue('tok')
    m.snapshot.mockReturnValue({
      verdict: { status: 'available', kind: 'version' },
      release: releaseFixture({ authenticated: false, authReason: 'unsigned manifest' })
    })
    await updates.checkForUpdates(true)
    await expect(updates.downloadApprovedUpdate()).rejects.toThrow(
      /not authenticated \(unsigned manifest\)/
    )
  })

  it('downloads with progress dedupe and reaches ready', async () => {
    const updates = await freshUpdates()
    m.listAccounts.mockResolvedValue([githubAccount()])
    m.getAccountToken.mockResolvedValue('tok')
    m.snapshot.mockReturnValue({
      verdict: { status: 'available', kind: 'version' },
      release: releaseFixture()
    })
    await updates.checkForUpdates(true)
    m.download.mockImplementation(async (options: {
      onProgress: (p: { pct: number | null }) => void
    }) => {
      options.onProgress({ pct: 50 })
      options.onProgress({ pct: 50 })
      options.onProgress({ pct: null })
      options.onProgress({ pct: 75 })
      return { ok: true, path: 'C:\\Users\\me\\Downloads\\Aspen-1.2.0-setup.exe' }
    })
    await updates.downloadApprovedUpdate()
    const downloading = m.send.mock.calls.filter(
      call =>
        call[0] === UPDATE_STATE_CHANNEL &&
        (call[1] as { phase: string }).phase === 'downloading'
    )
    const percents = downloading.map(call => (call[1] as { percent?: number }).percent)
    expect(percents).toEqual([undefined, 50, 75])
    const ready = m.send.mock.calls.find(
      call =>
        call[0] === UPDATE_STATE_CHANNEL &&
        (call[1] as { phase: string }).phase === 'ready'
    )
    expect(ready?.[1]).toMatchObject({
      version: '1.2.0',
      installerPath: 'C:\\Users\\me\\Downloads\\Aspen-1.2.0-setup.exe'
    })
  })

  it('throws the download error and stays recoverable', async () => {
    const updates = await freshUpdates()
    m.listAccounts.mockResolvedValue([githubAccount()])
    m.getAccountToken.mockResolvedValue('tok')
    m.snapshot.mockReturnValue({
      verdict: { status: 'available', kind: 'version' },
      release: releaseFixture()
    })
    await updates.checkForUpdates(true)
    m.download.mockResolvedValue({ ok: false, error: 'net down' })
    await expect(updates.downloadApprovedUpdate()).rejects.toThrow('net down')
    m.download.mockResolvedValue({ ok: true, path: 'C:\\dl\\Aspen.exe' })
    await expect(updates.downloadApprovedUpdate()).resolves.toBeUndefined()
  })

  it('collapses a second call while downloading', async () => {
    const updates = await freshUpdates()
    m.listAccounts.mockResolvedValue([githubAccount()])
    m.getAccountToken.mockResolvedValue('tok')
    m.snapshot.mockReturnValue({
      verdict: { status: 'available', kind: 'version' },
      release: releaseFixture()
    })
    await updates.checkForUpdates(true)
    let releaseDownload: ((value: { ok: boolean; path: string }) => void) | undefined
    m.download.mockImplementation(
      () =>
        new Promise(resolve => {
          releaseDownload = resolve as (value: { ok: boolean; path: string }) => void
        })
    )
    const first = updates.downloadApprovedUpdate()
    const second = updates.downloadApprovedUpdate()
    await expect(second).resolves.toBeUndefined()
    expect(m.download).toHaveBeenCalledTimes(1)
    releaseDownload?.({ ok: true, path: 'C:\\dl\\Aspen.exe' })
    await expect(first).resolves.toBeUndefined()
  })
})

describe('quitAndInstallUpdate', () => {
  it('refuses when the build cannot self-update', async () => {
    m.isPackaged = false
    const updates = await freshUpdates()
    expect(() => updates.quitAndInstallUpdate()).toThrow(/cannot self-update/)
  })

  it('refuses before a download finished', async () => {
    const updates = await freshUpdates()
    expect(() => updates.quitAndInstallUpdate()).toThrow(/No update is downloaded yet/)
  })

  it('runs the installer and quits once ready', async () => {
    const updates = await freshUpdates()
    m.listAccounts.mockResolvedValue([githubAccount()])
    m.getAccountToken.mockResolvedValue('tok')
    m.snapshot.mockReturnValue({
      verdict: { status: 'available', kind: 'version' },
      release: releaseFixture()
    })
    await updates.checkForUpdates(true)
    m.download.mockResolvedValue({ ok: true, path: 'C:\\dl\\Aspen-1.2.0-setup.exe' })
    await updates.downloadApprovedUpdate()
    m.runInstaller.mockReturnValue({ ok: true })
    updates.quitAndInstallUpdate()
    expect(m.runInstaller).toHaveBeenCalledWith('C:\\dl\\Aspen-1.2.0-setup.exe')
    expect(m.quit).toHaveBeenCalled()
  })

  it('throws the installer error', async () => {
    const updates = await freshUpdates()
    m.listAccounts.mockResolvedValue([githubAccount()])
    m.getAccountToken.mockResolvedValue('tok')
    m.snapshot.mockReturnValue({
      verdict: { status: 'available', kind: 'version' },
      release: releaseFixture()
    })
    await updates.checkForUpdates(true)
    m.download.mockResolvedValue({ ok: true, path: 'C:\\dl\\Aspen.exe' })
    await updates.downloadApprovedUpdate()
    m.runInstaller.mockReturnValue({ ok: false, error: 'installer blew up' })
    expect(() => updates.quitAndInstallUpdate()).toThrow('installer blew up')
    expect(m.quit).not.toHaveBeenCalled()
  })
})

describe('initUpdates', () => {
  it('does nothing beyond configure for unpackaged builds', async () => {
    vi.useFakeTimers()
    m.isPackaged = false
    const updates = await freshUpdates()
    updates.initUpdates()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(m.configure).toHaveBeenCalledWith(null)
    expect(m.isAutoUpdateChecksEnabled).not.toHaveBeenCalled()
    expect(m.check).not.toHaveBeenCalled()
  })

  it('schedules the startup check for packaged builds', async () => {
    vi.useFakeTimers()
    const updates = await freshUpdates()
    m.isAutoUpdateChecksEnabled.mockResolvedValue(true)
    updates.initUpdates()
    await vi.advanceTimersByTimeAsync(0)
    expect(m.configure).toHaveBeenCalledWith('C:\\Users\\me\\AppData\\Roaming\\Aspen')
    await vi.advanceTimersByTimeAsync(7_999)
    expect(m.check).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(m.check).toHaveBeenCalled()
  })

  it('honors a disabled auto-update setting', async () => {
    vi.useFakeTimers()
    const updates = await freshUpdates()
    m.isAutoUpdateChecksEnabled.mockResolvedValue(false)
    updates.initUpdates()
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(m.check).not.toHaveBeenCalled()
  })
})