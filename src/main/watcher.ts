import { existsSync, watch, type FSWatcher } from 'fs'
import { resolve } from 'path'
import { getMainWindow } from './windows'
import { isAutoRefreshEnabled } from './settings'
import { REPO_CHANGED_CHANNEL } from '../shared/ipc'
import { shouldIgnore } from './watch-filter'


const DEBOUNCE_MS = 300

let watcher: FSWatcher | null = null
let watchedPath: string | null = null
let timer: NodeJS.Timeout | null = null
let lastEmitted = 0

export function startWatching(repoPath: string): void {
  const target = resolve(repoPath)
  if (watchedPath === target && watcher !== null) return
  stopWatching()

  if (!existsSync(target)) return

  try {
    watcher = watch(target, { recursive: true }, (_event, filename) => {
      if (filename === null) {
        schedule(target)
        return
      }
      if (shouldIgnore(target, filename)) return
      schedule(target)
    })
    watcher.on('error', () => {
      stopWatching()
    })
    watchedPath = target
  } catch {
    watcher = null
    watchedPath = null
  }
}

export function stopWatching(): void {
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }
  if (watcher !== null) {
    watcher.close()
    watcher = null
  }
  watchedPath = null
}

export function getWatchedPath(): string | null {
  return watchedPath
}

function schedule(repoPath: string): void {
  if (timer !== null) return
  timer = setTimeout(() => {
    timer = null
    void emit(repoPath)
  }, DEBOUNCE_MS)
}

async function emit(repoPath: string): Promise<void> {
  if (watchedPath === null) return
  if (!(await isAutoRefreshEnabled())) return
  const now = Date.now()
  if (now - lastEmitted < DEBOUNCE_MS) {
    if (watchedPath !== null) schedule(repoPath)
    return
  }
  lastEmitted = now
  getMainWindow()?.webContents.send(REPO_CHANGED_CHANNEL, repoPath)
}
