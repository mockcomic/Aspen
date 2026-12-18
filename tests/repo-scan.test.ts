import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { REPOS_CHANGED_CHANNEL } from '../src/shared/ipc'
import type { Repository } from '../src/shared/models'

const m = vi.hoisted(() => ({
  watch: vi.fn(),
  getScanSettings: vi.fn(),
  listRepositories: vi.fn(),
  addRepository: vi.fn(),
  removeRepositoriesByIds: vi.fn(),
  forgetScanDismissals: vi.fn(),
  getMainWindow: vi.fn(),
  getWatchedPath: vi.fn(),
  stopWatching: vi.fn(),
  send: vi.fn()
}))

vi.mock('fs', async () => {
  const actual = await import('fs')
  return { ...actual, watch: m.watch }
})

vi.mock('../src/main/settings', () => ({
  getScanSettings: m.getScanSettings,
  listRepositories: m.listRepositories,
  addRepository: m.addRepository,
  removeRepositoriesByIds: m.removeRepositoriesByIds,
  forgetScanDismissals: m.forgetScanDismissals
}))

vi.mock('../src/main/windows', () => ({
  getMainWindow: m.getMainWindow
}))

vi.mock('../src/main/watcher', () => ({
  getWatchedPath: m.getWatchedPath,
  stopWatching: m.stopWatching
}))

type RepoScanModule = typeof import('../src/main/repo-scan')

const roots: string[] = []

async function freshScan(): Promise<RepoScanModule> {
  vi.resetModules()
  return await import('../src/main/repo-scan')
}

function scanFolder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'aspen-scan-'))
  roots.push(dir)
  return dir
}

function gitRepo(folder: string, name: string): string {
  const p = join(folder, name)
  mkdirSync(join(p, '.git'), { recursive: true })
  writeFileSync(join(p, 'file.txt'), 'x', 'utf8')
  return p
}

function repo(id: string, path: string): Repository {
  return { id, path, name: path.split(/[\\/]/).pop() ?? path } as Repository
}

let folderWatcherCb: (() => void) | undefined

beforeEach(() => {
  m.watch.mockReset()
  m.getScanSettings.mockReset()
  m.listRepositories.mockReset()
  m.addRepository.mockReset()
  m.removeRepositoriesByIds.mockReset()
  m.forgetScanDismissals.mockReset()
  m.getMainWindow.mockReset()
  m.getWatchedPath.mockReset()
  m.stopWatching.mockReset()
  m.send.mockReset()
  m.getMainWindow.mockReturnValue({ webContents: { send: m.send } })
  m.getWatchedPath.mockReturnValue(null)
  m.listRepositories.mockResolvedValue([])
  m.removeRepositoriesByIds.mockResolvedValue([])
  m.addRepository.mockImplementation(async (path: string) => repo(`id-${path}`, path))
  folderWatcherCb = undefined
  m.watch.mockImplementation((_folder: string, _options: unknown, cb: () => void) => {
    folderWatcherCb = cb
    return { on: vi.fn(), close: vi.fn() }
  })
})

afterEach(() => {
  vi.useRealTimers()
})

afterAll(() => {
  for (const dir of roots) rmSync(dir, { recursive: true, force: true })
})

describe('scanRepositories', () => {
  it('returns empty when no scan folder is configured', async () => {
    m.getScanSettings.mockResolvedValue({ folder: '', dismissed: [] })
    const scan = await freshScan()
    const outcome = await scan.scanRepositories()
    expect(outcome).toEqual({ added: [], removed: [] })
    expect(m.addRepository).not.toHaveBeenCalled()
    expect(m.send).not.toHaveBeenCalled()
  })

  it('returns empty when the folder cannot be read', async () => {
    m.getScanSettings.mockResolvedValue({ folder: join(tmpdir(), 'aspen-missing-folder'), dismissed: [] })
    const scan = await freshScan()
    expect(await scan.scanRepositories()).toEqual({ added: [], removed: [] })
  })

  it('discovers git repositories and skips noise', async () => {
    const folder = scanFolder()
    const repoA = gitRepo(folder, 'repoA')
    const repoB = gitRepo(folder, 'repoB')
    mkdirSync(join(folder, 'plain'), { recursive: true })
    mkdirSync(join(folder, '.hidden'), { recursive: true })
    writeFileSync(join(folder, 'loose.txt'), 'x', 'utf8')
    m.getScanSettings.mockResolvedValue({ folder, dismissed: [] })
    const scan = await freshScan()
    const outcome = await scan.scanRepositories()
    expect(outcome.added.map(r => r.path).sort()).toEqual([resolve(repoA), resolve(repoB)].sort())
    expect(outcome.removed).toEqual([])
    expect(m.send).toHaveBeenCalledWith(REPOS_CHANGED_CHANNEL, outcome)
  })

  it('removes stored repos that vanished from the folder', async () => {
    const folder = scanFolder()
    const repoA = gitRepo(folder, 'repoA')
    const gone = join(folder, 'repoGone')
    const storedA = repo('a1', repoA)
    const storedGone = repo('g1', gone)
    m.getScanSettings.mockResolvedValue({ folder, dismissed: [] })
    m.listRepositories.mockResolvedValue([storedA, storedGone])
    m.removeRepositoriesByIds.mockImplementation(async (ids: string[]) =>
      [storedA, storedGone].filter(r => ids.includes(r.id))
    )
    const scan = await freshScan()
    const outcome = await scan.scanRepositories()
    expect(m.removeRepositoriesByIds).toHaveBeenCalledWith(['g1'])
    expect(outcome.removed).toEqual([storedGone])
    expect(outcome.added).toEqual([])
    expect(m.send).toHaveBeenCalled()
  })

  it('stops the watcher when the watched repo is removed', async () => {
    const folder = scanFolder()
    const gone = join(folder, 'repoGone')
    const storedGone = repo('g1', gone)
    m.getScanSettings.mockResolvedValue({ folder, dismissed: [] })
    m.listRepositories.mockResolvedValue([storedGone])
    m.removeRepositoriesByIds.mockResolvedValue([storedGone])
    m.getWatchedPath.mockReturnValue(resolve(gone))
    const scan = await freshScan()
    await scan.scanRepositories()
    expect(m.stopWatching).toHaveBeenCalled()
  })

  it('keeps the watcher when another repo is removed', async () => {
    const folder = scanFolder()
    const gone = join(folder, 'repoGone')
    const storedGone = repo('g1', gone)
    m.getScanSettings.mockResolvedValue({ folder, dismissed: [] })
    m.listRepositories.mockResolvedValue([storedGone])
    m.removeRepositoriesByIds.mockResolvedValue([storedGone])
    m.getWatchedPath.mockReturnValue(resolve(join(folder, 'other')))
    const scan = await freshScan()
    await scan.scanRepositories()
    expect(m.stopWatching).not.toHaveBeenCalled()
  })

  it('does not add dismissed candidates', async () => {
    const folder = scanFolder()
    const repoB = gitRepo(folder, 'repoB')
    m.getScanSettings.mockResolvedValue({ folder, dismissed: [resolve(repoB)] })
    const scan = await freshScan()
    const outcome = await scan.scanRepositories()
    expect(outcome.added).toEqual([])
    expect(m.forgetScanDismissals).not.toHaveBeenCalled()
  })

  it('un-dismisses stale keys that left the folder', async () => {
    const folder = scanFolder()
    const repoB = gitRepo(folder, 'repoB')
    const staleDismissed = join(folder, 'old-repo')
    m.getScanSettings.mockResolvedValue({ folder, dismissed: [staleDismissed] })
    const scan = await freshScan()
    const outcome = await scan.scanRepositories()
    expect(outcome.added.map(r => r.path)).toEqual([resolve(repoB)])
    expect(m.forgetScanDismissals).toHaveBeenCalledTimes(1)
    const keys = m.forgetScanDismissals.mock.calls[0][0] as string[]
    expect(keys).toHaveLength(1)
    expect(keys[0]).toBe(resolve(staleDismissed).replace(/\\/g, '/').toLowerCase())
  })

  it('notifies removal hooks', async () => {
    const folder = scanFolder()
    const gone = join(folder, 'repoGone')
    const storedGone = repo('g1', gone)
    m.getScanSettings.mockResolvedValue({ folder, dismissed: [] })
    m.listRepositories.mockResolvedValue([storedGone])
    m.removeRepositoriesByIds.mockResolvedValue([storedGone])
    const scan = await freshScan()
    const hook = vi.fn()
    scan.onScannedRemoval(hook)
    await scan.scanRepositories()
    expect(hook).toHaveBeenCalledWith([storedGone])
  })

  it('coalesces concurrent scans and rescans once when queued', async () => {
    const folder = scanFolder()
    gitRepo(folder, 'repoA')
    m.getScanSettings.mockResolvedValue({ folder, dismissed: [] })
    const scan = await freshScan()
    const first = scan.scanRepositories()
    const second = scan.scanRepositories()
    expect(second).toBe(first)
    await first
    await new Promise(resolveDone => setImmediate(resolveDone))
    expect(m.getScanSettings).toHaveBeenCalledTimes(2)
  })
})

describe('scheduleScan', () => {
  it('debounces repeated schedules into one scan', async () => {
    vi.useFakeTimers()
    const folder = scanFolder()
    gitRepo(folder, 'repoA')
    m.getScanSettings.mockResolvedValue({ folder, dismissed: [] })
    const scan = await freshScan()
    scan.scheduleScan()
    scan.scheduleScan()
    vi.advanceTimersByTime(999)
    await vi.advanceTimersByTimeAsync(1)
    expect(m.getScanSettings).toHaveBeenCalledTimes(1)
  })

  it('resyncs and restarts the folder watcher', async () => {
    vi.useFakeTimers()
    const folder = scanFolder()
    gitRepo(folder, 'repoA')
    m.getScanSettings.mockResolvedValue({ folder, dismissed: [] })
    const scan = await freshScan()
    const outcome = await scan.resyncScanFolder()
    expect(m.watch).toHaveBeenCalledWith(folder, { recursive: false }, expect.any(Function))
    expect(outcome.added).toHaveLength(1)
    expect(typeof folderWatcherCb).toBe('function')
    folderWatcherCb?.()
    await vi.advanceTimersByTimeAsync(1000)
    expect(m.getScanSettings).toHaveBeenCalledTimes(3)
  })

  it('tolerates a folder watcher failure', async () => {
    const folder = scanFolder()
    m.getScanSettings.mockResolvedValue({ folder, dismissed: [] })
    m.watch.mockImplementation(() => {
      throw new Error('ENOSPC')
    })
    const scan = await freshScan()
    await scan.resyncScanFolder()
    expect(m.watch).toHaveBeenCalled()
  })

  it('skips the watcher when no folder is configured', async () => {
    m.getScanSettings.mockResolvedValue({ folder: '', dismissed: [] })
    const scan = await freshScan()
    await scan.resyncScanFolder()
    expect(m.watch).not.toHaveBeenCalled()
  })

  it('initRepoScan scans once at startup', async () => {
    const folder = scanFolder()
    gitRepo(folder, 'repoA')
    m.getScanSettings.mockResolvedValue({ folder, dismissed: [] })
    const scan = await freshScan()
    await scan.initRepoScan()
    expect(m.getScanSettings).toHaveBeenCalledTimes(2)
    expect(m.watch).toHaveBeenCalled()
  })

  it('stopRepoScan clears the timer and closes the watcher', async () => {
    vi.useFakeTimers()
    const folder = scanFolder()
    m.getScanSettings.mockResolvedValue({ folder, dismissed: [] })
    const scan = await freshScan()
    await scan.resyncScanFolder()
    const watcherClose = (m.watch.mock.results[0]?.value as { close: ReturnType<typeof vi.fn> }).close
    scan.scheduleScan()
    scan.stopRepoScan()
    vi.advanceTimersByTime(2000)
    expect(m.getScanSettings).toHaveBeenCalledTimes(2)
    expect(watcherClose).toHaveBeenCalled()
  })
})