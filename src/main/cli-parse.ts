/**
 * Pure argument parsing for the `github` CLI verbs (GitHub Desktop's
 * src/cli/main.ts). Kept free of electron imports so it stays unit-testable.
 *
 *   github                  → focus the running app
 *   github open <path>      → add + focus a repository folder
 *   github clone [-b <br>] <url> → clone, optionally check out a branch
 */
export type CliCommand =
  | { kind: 'focus' }
  | { kind: 'open'; path: string }
  | { kind: 'clone'; url: string; branch: string | null }

export function parseCliArgs(args: ReadonlyArray<string>): CliCommand {
  const [head, ...rest] = args
  if (head === 'open') {
    const path = rest[0]
    if (path !== undefined && path.trim().length > 0) {
      return { kind: 'open', path: path.trim() }
    }
    return { kind: 'focus' }
  }
  if (head === 'clone') {
    let branch: string | null = null
    let i = 0
    while (
      i < rest.length &&
      (rest[i] === '-b' || rest[i] === '--branch') &&
      rest[i + 1] !== undefined
    ) {
      branch = rest[i + 1]!.trim()
      i += 2
    }
    const url = rest[i]
    if (
      url !== undefined &&
      url.trim().length > 0 &&
      !url.startsWith('-')
    ) {
      return { kind: 'clone', url: url.trim(), branch }
    }
    return { kind: 'focus' }
  }
  return { kind: 'focus' }
}