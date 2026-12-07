/**
 * Pure submodule-status parsing (GD's lib/git/submodule.ts /
 * models/submodule.ts) for the Repository ▸ Submodules… dialog.
 * Expects `git submodule status --recursive` lines:
 *   <flag><sha> <path> [(<describe>)]
 * where flag is ' ' ok, '-' uninitialized, '+' checked-out sha differs from
 * the index, 'U' merge conflict.
 */
export interface SubmoduleEntry {
  readonly path: string
  readonly sha: string
  readonly flag: 'ok' | 'uninitialized' | 'updated' | 'conflicted'
  /** Trailing describe/tag from the status line, when git printed one. */
  readonly describe: string | null
}

const LINE_RE = /^([\-+U ])([0-9a-f]{7,40})\s+([^\s(]+)(?:\s+\(([^)]+)\))?\s*$/

function flagOf(char: string): SubmoduleEntry['flag'] {
  if (char === '-') return 'uninitialized'
  if (char === '+') return 'updated'
  if (char === 'U') return 'conflicted'
  return 'ok'
}

export function parseSubmoduleStatus(stdout: string): SubmoduleEntry[] {
  const entries: SubmoduleEntry[] = []
  for (const line of stdout.split('\n')) {
    const match = line.match(LINE_RE)
    if (match === null) continue
    const flagChar = match[1]
    const sha = match[2]
    const path = match[3]
    const describe = match[4]
    if (
      flagChar === undefined ||
      sha === undefined ||
      path === undefined
    ) {
      continue
    }
    entries.push({
      path,
      sha,
      flag: flagOf(flagChar),
      describe: describe !== undefined && describe.length > 0 ? describe : null
    })
  }
  return entries
}