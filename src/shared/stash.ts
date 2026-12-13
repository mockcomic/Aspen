/**
 * Stash restore failure helpers.
 *
 * `git stash apply/pop --index` can be rejected in several recoverable ways:
 * the stashed staged state collides with the current index ("already exists
 * in index"), an untracked file in the stash collides with a working-tree
 * file ("could not restore untracked files from stash"), or a partially
 * applied stash leaves local changes behind ("would be overwritten by
 * merge"). This module recognizes those rejections so the store can offer
 * concrete ways through instead of a raw git error toast.
 */

export type StashApplyFailureKind =
  | 'index-conflict'
  | 'untracked-collision'
  | 'local-changes'
  | 'merge-conflict'

export interface StashApplyFailure {
  readonly kind: StashApplyFailureKind
  /** Colliding paths, repo-relative. Empty when git named none. */
  readonly paths: ReadonlyArray<string>
  /** Raw git output (stderr + stdout), trimmed and capped. */
  readonly message: string
}

export type StashApplyResult =
  | { readonly applied: true }
  | { readonly applied: false; readonly failure: StashApplyFailure }

export const STASH_MESSAGE_LIMIT = 1200

export function capStashMessage(text: string): string {
  const trimmed = text.trim()
  return trimmed.length > STASH_MESSAGE_LIMIT
    ? `${trimmed.slice(0, STASH_MESSAGE_LIMIT)}…`
    : trimmed
}

function splitLines(output: string): string[] {
  return output.split(/\r?\n/)
}

function indexConflictPaths(output: string): string[] {
  const paths: string[] = []
  for (const line of splitLines(output)) {
    const match = /^error:\s*(.+):\s*already exists in index$/.exec(line.trim())
    if (match !== null && !paths.includes(match[1])) {
      paths.push(match[1])
    }
  }
  return paths
}

function untrackedCollisionPaths(output: string): string[] {
  const paths: string[] = []
  for (const line of splitLines(output)) {
    const match = /^(.+) already exists, no checkout$/.exec(line.trim())
    if (match !== null && !paths.includes(match[1])) {
      paths.push(match[1])
    }
  }
  return paths
}

function overwrittenMergePaths(output: string): string[] {
  const paths: string[] = []
  let inList = false
  for (const line of splitLines(output)) {
    if (/would be overwritten by merge/i.test(line)) {
      inList = true
      continue
    }
    if (!inList) continue
    if (line.startsWith('\t')) {
      const path = line.trim()
      if (path.length > 0 && !paths.includes(path)) {
        paths.push(path)
      }
      continue
    }
    if (line.trim().length > 0) {
      // Any other non-empty line ("Please commit your changes…") ends the list.
      inList = false
    }
  }
  return paths
}

/**
 * Recognize a stash apply/pop rejection in git's output. Precedence:
 * index-conflict → untracked-collision → local-changes. `null` means the
 * output is not one of the known recoverable rejections (real merge
 * conflicts are detected separately by the caller from the repo state).
 */
export function classifyStashApplyError(
  stderr: string,
  stdout: string
): StashApplyFailure | null {
  const raw = `${stderr}\n${stdout}`
  if (raw.trim().length === 0) return null
  const message = capStashMessage(raw)

  if (/already exists in index/i.test(raw) || /conflicts in index/i.test(raw)) {
    return {
      kind: 'index-conflict',
      paths: indexConflictPaths(raw),
      message
    }
  }
  if (/could not restore untracked files from stash/i.test(raw)) {
    return {
      kind: 'untracked-collision',
      paths: untrackedCollisionPaths(raw),
      message
    }
  }
  if (/would be overwritten by merge/i.test(raw)) {
    return {
      kind: 'local-changes',
      paths: overwrittenMergePaths(raw),
      message
    }
  }
  return null
}