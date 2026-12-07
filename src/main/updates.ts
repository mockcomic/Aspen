import { app } from 'electron'
import { statSync } from 'node:fs'
import { dirname } from 'node:path'
import type { UpdateCheckResult, UpdateState } from '../shared/updates'
import {
  chooseAsset,
  LATEST_RELEASE_URL,
  RELEASES_URL,
  type SanitizedAsset,
  type SanitizedRelease
} from '../shared/updates'
import { UPDATE_STATE_CHANNEL } from '../shared/ipc'
import { getMainWindow } from './windows'
import { getAccountToken, listAccounts } from './accounts'
import { isAutoUpdateChecksEnabled } from './settings'
import {
  check,
  configure,
  download,
  runInstaller,
  snapshot,
  type CheckOutcome
} from './update-core'


const STARTUP_CHECK_DELAY_MS = 8_000

export function canSelfUpdate(): boolean {
  return (
    app.isPackaged &&
    process.platform === 'win32' &&
    process.env['PORTABLE_EXECUTABLE_DIR'] === undefined
  )
}

let lastPercent = -1
let lastBroadcast: UpdateState | null = null
let offeredAsset: SanitizedAsset | null = null

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function appBuildMs(): number {
  try {
    return statSync(dirname(app.getPath('exe'))).mtimeMs
  } catch {
    return NaN
  }
}

function broadcast(state: Omit<UpdateState, 'canInstall' | 'releaseUrl'> & {
  releaseUrl?: string
}): void {
  const full: UpdateState = {
    ...state,
    canInstall: canSelfUpdate(),
    releaseUrl: state.releaseUrl ?? LATEST_RELEASE_URL
  }
  lastBroadcast = full
  getMainWindow()?.webContents.send(UPDATE_STATE_CHANNEL, full)
}

function offerRelease(release: SanitizedRelease, kind: 'version' | 'build'): void {
  offeredAsset = chooseAsset(release, process.env['PORTABLE_EXECUTABLE_DIR'] !== undefined)
  broadcast({
    phase: 'available',
    version: release.versionLabel,
    kind,
    authenticated: release.authenticated === true,
    authReason: release.authReason ?? null,
    notes: release.notes,
    releaseUrl: release.url
  })
}

function resultFrom(
  outcome: CheckOutcome,
  currentVersion: string,
  release: SanitizedRelease | null
): UpdateCheckResult {
  const base: Pick<UpdateCheckResult, 'currentVersion' | 'releaseSeen' | 'releaseUrl'> = {
    currentVersion,
    releaseSeen: release !== null,
    releaseUrl: release !== null ? release.url : RELEASES_URL
  }
  if (outcome.status === 'error') {
    return { ...base, status: 'error', error: outcome.error ?? 'The update check failed.' }
  }
  if (outcome.status === 'available') {
    return {
      ...base,
      status: 'available',
      version: release?.versionLabel,
      kind: outcome.kind,
      authenticated: release?.authenticated === true,
      authReason: release?.authReason ?? null,
      notes: release?.notes
    }
  }
  if (outcome.status === 'up-to-date') return { ...base, status: 'up-to-date' }
  return { ...base, status: 'up-to-date' }
}

async function githubApiHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {}
  try {
    const accounts = await listAccounts()
    const account = accounts.find(
      a => a.provider === 'github' && a.apiBase === 'https://api.github.com'
    )
    if (account !== undefined) {
      const token = await getAccountToken(account)
      if (token !== null) headers.Authorization = `Bearer ${token}`
    }
  } catch {
  }
  return headers
}

export async function checkForUpdates(manual: boolean): Promise<UpdateCheckResult> {
  const currentVersion = app.getVersion()
  broadcast({ phase: 'checking' })
  let headers: Record<string, string> = {}
  try {
    headers = await githubApiHeaders()
  } catch (err) {
    const error = messageOf(err)
    broadcast({ phase: 'error', error })
    return { status: 'error', currentVersion, releaseSeen: false, releaseUrl: RELEASES_URL, error }
  }
  const outcome = await check({
    appVersion: currentVersion,
    appPublishMs: appBuildMs(),
    headers
  })
  const snap = snapshot(currentVersion, appBuildMs())
  if (outcome.status === 'error') {
    broadcast({ phase: 'error', error: outcome.error ?? 'The update check failed.' })
    return resultFrom(outcome, currentVersion, snap.release)
  }
  if (snap.verdict.status === 'available' && snap.release !== null) {
    offerRelease(snap.release, snap.verdict.kind)
    return resultFrom(outcome, currentVersion, snap.release)
  }
  offeredAsset = null
  if (snap.verdict.status === 'up-to-date') {
    broadcast({ phase: 'up-to-date', releaseUrl: snap.release?.url ?? RELEASES_URL })
    return {
      status: 'up-to-date',
      currentVersion,
      releaseSeen: snap.release !== null,
      releaseUrl: snap.release?.url ?? RELEASES_URL
    }
  }
  const error = snap.error
    ?? 'Aspen has no published releases yet, so there is nothing to update to.'
  if (manual) broadcast({ phase: 'error', error })
  return { status: 'error', currentVersion, releaseSeen: false, releaseUrl: RELEASES_URL, error }
}

function downloadsDir(): string {
  return app.getPath('downloads')
}

let downloading = false

export async function downloadApprovedUpdate(): Promise<void> {
  if (!canSelfUpdate()) {
    throw new Error(
      'This build cannot self-update — download the installer from the releases page.'
    )
  }
  if (downloading || lastBroadcast?.phase === 'ready') return
  const snap = snapshot(app.getVersion(), appBuildMs())
  const release = snap.release
  if (release === null || offeredAsset === null) {
    throw new Error('No update is available — run "Check for updates…" first.')
  }
  if (release.authenticated !== true) {
    throw new Error(
      release.authReason
        ? `That update is not authenticated (${release.authReason}) — open the releases page instead.`
        : 'That update is not authenticated — open the releases page instead.'
    )
  }
  downloading = true
  broadcast({ phase: 'downloading', version: release.versionLabel })
  try {
    const res = await download({
      asset: offeredAsset,
      authenticated: release.authenticated,
      destDir: downloadsDir(),
      tag: release.tag,
      onProgress: p => {
        const percent = p.pct === null ? undefined : p.pct
        if (percent === undefined || percent === lastPercent) return
        lastPercent = percent
        broadcast({ phase: 'downloading', version: release.versionLabel, percent })
      }
    })
    if (!res.ok) throw new Error(res.error)
    broadcast({
      phase: 'ready',
      version: release.versionLabel,
      installerPath: res.path,
      releaseUrl: release.url
    })
  } finally {
    downloading = false
  }
}

export function quitAndInstallUpdate(): void {
  if (!canSelfUpdate()) {
    throw new Error(
      'This build cannot self-update — download the installer from the releases page.'
    )
  }
  if (downloading || lastBroadcast?.phase !== 'ready' || !lastBroadcast.installerPath) {
    throw new Error('No update is downloaded yet — run "Check for updates…" first.')
  }
  const res = runInstaller(lastBroadcast.installerPath)
  if (!res.ok) throw new Error(res.error)
  app.quit()
}

export function initUpdates(): void {
  configure(app.isPackaged ? app.getPath('userData') : null)
  if (!app.isPackaged) return
  void isAutoUpdateChecksEnabled()
    .then(enabled => {
      if (!enabled) return
      setTimeout(() => {
        void checkForUpdates(false).catch(() => undefined)
      }, STARTUP_CHECK_DELAY_MS)
    })
    .catch(() => undefined)
}
