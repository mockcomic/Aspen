import { execFile } from 'child_process'
import { app } from 'electron'
import { stat } from 'fs/promises'
import { join } from 'path'
import {
  validCopilotAppPath,
  type CopilotAppOpenResult
} from '../shared/copilot-app'
import { getPublicSettings } from './settings'

/**
 * GitHub Copilot app discovery + launch (GD's lib/copilot-app). GD finds the
 * app via the Windows uninstall registry key; Aspen checks the configured
 * override first, then the usual per-user install locations.
 */

async function existsFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile()
  } catch {
    return false
  }
}

export async function resolveCopilotApp(): Promise<string | null> {
  const settings = await getPublicSettings()
  const configured = settings.copilotAppPath.trim()
  if (
    configured.length > 0 &&
    validCopilotAppPath(configured, process.platform) &&
    (await existsFile(configured))
  ) {
    return configured
  }
  if (process.platform !== 'win32') return null
  const local =
    process.env.LOCALAPPDATA ?? join(app.getPath('home'), 'AppData', 'Local')
  const programFiles = process.env['ProgramFiles'] ?? 'C:\\Program Files'
  const candidates = [
    join(local, 'Programs', 'GitHub Copilot', 'GitHub Copilot.exe'),
    join(local, 'GitHub Copilot', 'GitHub Copilot.exe'),
    join(programFiles, 'GitHub Copilot', 'GitHub Copilot.exe')
  ]
  for (const candidate of candidates) {
    if (await existsFile(candidate)) return candidate
  }
  return null
}

/** GD's openInCopilotApp: `copilot open <repoPath>` with a 30s cold-start budget. */
export async function openInCopilotApp(
  repoPath: string
): Promise<CopilotAppOpenResult> {
  const exe = await resolveCopilotApp()
  if (exe === null) return { kind: 'not-found' }
  if (!repoPath.includes('/') && !repoPath.includes('\\')) {
    // Defensive: repo paths are absolute in Aspen; keep GD's guard shape.
    return { kind: 'launch-failed', message: 'The repository path must be absolute.' }
  }
  try {
    await new Promise<void>((resolvePromise, rejectPromise) => {
      execFile(
        exe,
        ['open', repoPath],
        { timeout: 30_000, windowsHide: true },
        err => {
          if (err) rejectPromise(err)
          else resolvePromise()
        }
      )
    })
    return { kind: 'opened' }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code === 'ENOENT') return { kind: 'not-found' }
    const detail = err instanceof Error ? err.message : String(err)
    return {
      kind: 'launch-failed',
      message: `Could not open the repository in GitHub Copilot. ${detail}`
    }
  }
}