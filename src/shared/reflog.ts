/**
 * Pure reflog parsing (GD's lib/git/reflog.ts) for the Show reflog… dialog.
 * Expects `git reflog --date=iso HEAD -n N` output lines:
 *   a1b2c3d HEAD@{2024-01-01 12:00:00 -0800}: commit: message
 */
export interface ReflogEntry {
  readonly sha: string
  readonly ref: string
  readonly message: string
}

const LINE_RE = /^([0-9a-f]{7,40})\s+HEAD@\{([^}]+)\}:\s*(.*)$/

export function parseReflog(stdout: string): ReflogEntry[] {
  const entries: ReflogEntry[] = []
  for (const line of stdout.split('\n')) {
    const match = line.match(LINE_RE)
    if (match === null) continue
    const sha = match[1]
    const ref = match[2]
    const message = match[3]
    if (sha === undefined || ref === undefined || message === undefined) {
      continue
    }
    entries.push({ sha, ref: `HEAD@{${ref}}`, message })
  }
  return entries
}