/**
 * GitHub Copilot app integration (GD's lib/copilot-app): discovery, launch
 * result shape, and the marketing URL for the not-found dialog.
 */

export const COPILOT_APP_MARKETING_URL =
  'https://gh.io/app?utm_source=github_desktop_app'

export type CopilotAppOpenResult =
  | { readonly kind: 'opened' }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'launch-failed'; readonly message: string }

/**
 * Validates a configured Copilot-app executable path: absolute, no NUL, and
 * (on Windows) an .exe — mirroring GD's getCopilotAppExecutable.
 */
export function validCopilotAppPath(path: string, platform: string): boolean {
  const trimmed = path.trim()
  if (trimmed.length === 0 || trimmed.includes('\0')) return false
  const absolute =
    trimmed.startsWith('/') ||
    trimmed.startsWith('\\') ||
    /^[A-Za-z]:[\\/]/.test(trimmed)
  if (!absolute) return false
  if (platform === 'win32' && !trimmed.toLowerCase().endsWith('.exe')) {
    return false
  }
  return true
}