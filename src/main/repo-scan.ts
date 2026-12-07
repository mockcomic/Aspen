import { watch, type FSWatcher } from 'fs'
import { readdir } from 'fs/promises'
import { join, resolve } from 'path'
import type { RepoScanOutcome, Repository } from '../shared/models'
import { REPOS_CHANGED_CHANNEL } from '../shared/ipc'
import { getMainWindow } from './windows'
import {
  addRepository,
  forgetScanDismissals,
  getScanSettings,
  listRepositories,
  removeRepositoriesByIds
} from './settings'
import { getWatchedPath, stopWatching } from './watcher'
import { pathKey, planScan, type ScannedEntry } from './repo-scan-plan'


const DEBOUNCE_MS = 1000

let folderWatcher: FSWatcher | null = null
let timer: NodeJS.Timeout | null = null
let currentScan: Promise<RepoScanOutcome> | null = null
let rescanQueued = false

const EMPTY: RepoScanOutcome = { added: [], removed: [] }

const removalHooks: Array<(removed: ReadonlyArray<Repository>) => void> = []

export function onScannedRemoval(
  hook: (removed: ReadonlyArray<Repository>) => void
): void {
  removalHooks.push(hook)
}

export function scanRepositories(): Promise<RepoScanOutcome> {
  if (currentScan !== null) {
    rescanQueued = true
    return currentScan
  }
  currentScan = runPass().finally(() => {
    currentScan = null
    if (rescanQueued) {
      rescanQueued = false
      void scanRepositories()
    }
  })
  return currentScan
}

async function runPass(): Promise<RepoScanOutcome> {
  const { folder, dismissed } = await getScanSettings()
  if (folder.length === 0) return EMPTY
  let names: string[]
  try {
    names = await readdir(folder)
  } catch {
    return EMPTY
  }

  const candidates: ScannedEntry[] = []
  for (const name of names) {
    if (name.startsWith('.')) continue
    const p = resolve(join(folder, name))
    try {
      const st = await readdir(p)
      if (!st.includes('.git')) continue
      candidates.push({ key: pathKey(p), path: p })
    } catch {
    }
  }

  const stored = await listRepositories()
  const plan = planScan({
    folderKey: pathKey(folder),
    candidates,
    stored: stored.map(r => ({ key: pathKey(r.path), path: r.path })),
    dismissed: dismissed.map(d => ({ key: pathKey(d), path: d }))
  })

  const added: Repository[] = []
  for (const path of plan.toAdd) added.push(await addRepository(path))

  const removeIds: string[] = []
  const removeKeys = new Set(plan.toRemove.map(pathKey))
  for (const r of stored) if (removeKeys.has(pathKey(r.path))) removeIds.push(r.id)
  const removed = await removeRepositoriesByIds(removeIds)

  if (plan.toUnDismiss.length > 0) {
    await forgetScanDismissals(plan.toUnDismiss.map(pathKey))
  }

  if (removed.length > 0) {
    const watched = getWatchedPath()
    if (
      watched !== null &&
      removed.some(r => resolve(r.path) === watched)
    ) {
      stopWatching()
    }
    for (const hook of removalHooks) hook(removed)
  }

  const outcome: RepoScanOutcome = { added, removed }
  if (added.length > 0 || removed.length > 0) {
    getMainWindow()?.webContents.send(REPOS_CHANGED_CHANNEL, outcome)
  }
  return outcome
}

function restartFolderWatcher(): void {
  if (folderWatcher !== null) {
    folderWatcher.close()
    folderWatcher = null
  }
  void getScanSettings().then(({ folder }) => {
    if (folder.length === 0) return
    try {
      const w = watch(folder, { recursive: false }, () => scheduleScan())
      w.on('error', () => {
        if (folderWatcher === w) folderWatcher = null
        w.close()
      })
      folderWatcher = w
    } catch {
      folderWatcher = null
    }
  })
}

export function scheduleScan(): void {
  if (timer !== null) return
  timer = setTimeout(() => {
    timer = null
    void scanRepositories()
  }, DEBOUNCE_MS)
}

export async function resyncScanFolder(): Promise<RepoScanOutcome> {
  restartFolderWatcher()
  await Promise.resolve()
  return scanRepositories()
}

export async function initRepoScan(): Promise<void> {
  restartFolderWatcher()
  await scanRepositories()
}

export function stopRepoScan(): void {
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }
  if (folderWatcher !== null) {
    folderWatcher.close()
    folderWatcher = null
  }
}
