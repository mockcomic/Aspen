import { resolve } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { REPO_CHANGED_CHANNEL } from '../src/shared/ipc'

const m = vi.hoisted(() => ({
  watch: vi.fn(),
  existsSync: vi.fn(() => true),
  getMainWindow: vi.fn(),
  isAutoRefreshEnabled: vi.fn(),
  send: vi.fn()
}))

vi.mock('fs', () => ({
  existsSync: m.existsSync,
  watch: m.watch
}))

vi.mock('../src/main/windows', () => ({
  getMainWindow: m.getMainWindow
}))

vi.mock('../src/main/settings', () => ({
  isAutoRefreshEnabled: m.isAutoRefreshEnabled
}))

import { getWatchedPath, startWatching, stopWatching } from '../src/main/watcher'

interface FakeFsWatcher {
  on(event: string, cb: () => void): void
  close(): void
  closed: boolean
}

let fsWatcher: FakeFsWatcher
let capturedErrorCb: (() => void) | undefined

function watchCallback(): (event: string, filename: string | null) => void {
  const call = m.watch.mock.calls[0]
  return call[2] as (event: string, filename: string | null) => void
}

let clockBase = Date.now() + 60_000_000

function freshClock(): void {
  clockBase += 10_000
  vi.useFakeTimers({ now: clockBase })
}

beforeEach(() => {
  m.watch.mockReset()
  m.existsSync.mockReset()
  m.existsSync.mockReturnValue(true)
  m.getMainWindow.mockReset()
  m.isAutoRefreshEnabled.mockReset()
  m.send.mockReset()
  m.isAutoRefreshEnabled.mockResolvedValue(true)
  m.getMainWindow.mockReturnValue({ webContents: { send: m.send } })
  capturedErrorCb = undefined
  fsWatcher = {
    closed: false,
    on: (_event: string, cb: () => void) => {
      if (_event === 'error') capturedErrorCb = cb
    },
    close: () => {
      fsWatcher.closed = true
    }
  }
  m.watch.mockImplementation(() => fsWatcher)
})

afterEach(() => {
  vi.useRealTimers()
  stopWatching()
})

describe('startWatching', () => {
  it('skips a path that does not exist', () => {
    m.existsSync.mockReturnValue(false)
    startWatching('/nope')
    expect(m.watch).not.toHaveBeenCalled()
    expect(getWatchedPath()).toBeNull()
  })

  it('watches the resolved path recursively', () => {
    startWatching('/repos/demo')
    expect(m.watch).toHaveBeenCalledTimes(1)
    const [target, options] = m.watch.mock.calls[0]
    expect(target).toBe(resolve('/repos/demo'))
    expect(options).toEqual({ recursive: true })
    expect(getWatchedPath()).toBe(resolve('/repos/demo'))
  })

  it('keeps the existing watcher when the same path starts again', () => {
    startWatching('/repos/demo')
    startWatching('/repos/demo')
    expect(m.watch).toHaveBeenCalledTimes(1)
  })

  it('replaces the watcher when the path changes', () => {
    startWatching('/repos/demo')
    startWatching('/repos/other')
    expect(fsWatcher.closed).toBe(true)
    expect(m.watch).toHaveBeenCalledTimes(2)
    expect(getWatchedPath()).toBe(resolve('/repos/other'))
  })

  it('tolerates a watch failure', () => {
    m.watch.mockImplementation(() => {
      throw new Error('EMFILE')
    })
    startWatching('/repos/demo')
    expect(getWatchedPath()).toBeNull()
  })
})

describe('change events', () => {
  it('emits the repo-changed channel after the debounce', async () => {
    freshClock()
    startWatching('/repos/demo')
    watchCallback()('change', 'src/app.ts')
    vi.advanceTimersByTime(299)
    expect(m.send).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(m.send).toHaveBeenCalledWith(REPO_CHANGED_CHANNEL, resolve('/repos/demo'))
  })

  it('emits for a null filename (watcher-level event)', async () => {
    freshClock()
    startWatching('/repos/demo')
    watchCallback()('rename', null)
    vi.advanceTimersByTime(299)
    await vi.advanceTimersByTimeAsync(1)
    expect(m.send).toHaveBeenCalledTimes(1)
  })

  it('ignores noise under .git/logs, .git/objects and node_modules', async () => {
    vi.useFakeTimers()
    startWatching('/repos/demo')
    const cb = watchCallback()
    cb('change', '.git/logs/HEAD')
    cb('change', '.git/objects/ab/cdef')
    cb('change', 'node_modules/pkg/index.js')
    await vi.advanceTimersByTimeAsync(300)
    expect(m.send).not.toHaveBeenCalled()
  })

  it('wakes up for significant git files', async () => {
    freshClock()
    startWatching('/repos/demo')
    const cb = watchCallback()
    cb('change', '.git/HEAD')
    cb('change', '.git/index')
    cb('change', 'refs/heads/main')
    vi.advanceTimersByTime(299)
    await vi.advanceTimersByTimeAsync(1)
    expect(m.send).toHaveBeenCalledTimes(1)
  })

  it('stays silent when auto-refresh is off', async () => {
    vi.useFakeTimers()
    m.isAutoRefreshEnabled.mockResolvedValue(false)
    startWatching('/repos/demo')
    watchCallback()('change', 'src/app.ts')
    await vi.advanceTimersByTimeAsync(300)
    expect(m.send).not.toHaveBeenCalled()
  })

  it('stays silent without a main window', async () => {
    vi.useFakeTimers()
    m.getMainWindow.mockReturnValue(null)
    startWatching('/repos/demo')
    watchCallback()('change', 'src/app.ts')
    await vi.advanceTimersByTimeAsync(300)
    expect(m.send).not.toHaveBeenCalled()
  })

  it('throttles a second burst inside the debounce window', async () => {
    freshClock()
    startWatching('/repos/demo')
    const cb = watchCallback()
    cb('change', 'a.ts')
    vi.advanceTimersByTime(299)
    await vi.advanceTimersByTimeAsync(1)
    expect(m.send).toHaveBeenCalledTimes(1)
    cb('change', 'b.ts')
    vi.advanceTimersByTime(99)
    await vi.advanceTimersByTimeAsync(1)
    expect(m.send).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(200)
    expect(m.send).toHaveBeenCalledTimes(2)
  })

  it('cancels a pending emit when watching stops', async () => {
    vi.useFakeTimers()
    startWatching('/repos/demo')
    watchCallback()('change', 'src/app.ts')
    stopWatching()
    await vi.advanceTimersByTimeAsync(300)
    expect(m.send).not.toHaveBeenCalled()
    expect(getWatchedPath()).toBeNull()
  })

  it('stops on a watcher error', () => {
    startWatching('/repos/demo')
    capturedErrorCb?.()
    expect(fsWatcher.closed).toBe(true)
    expect(getWatchedPath()).toBeNull()
  })
})