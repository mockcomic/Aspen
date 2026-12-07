/**
 * Pure commit-guard helpers (GitHub Desktop's hook-failed dialog and
 * files-too-large check).
 */

/** GitHub rejects files larger than this when pushing. */
export const GITHUB_FILE_LIMIT_MB = 100

/**
 * True when a git error came from a hook (GD shows its dedicated
 * hook-failed dialog instead of a plain toast).
 */
export function isHookFailure(message: string): boolean {
  return (
    /hook/i.test(message) ||
    /\b(pre-commit|post-commit|post-checkout|post-merge|commit-msg|pre-push|pre-rebase|prepare-commit-msg)\b/i.test(
      message
    )
  )
}

/** One line per oversized file: "path (NN MB)". */
export function formatLargeFiles(
  files: ReadonlyArray<{ path: string; sizeMb: number }>
): string {
  return files.map(f => `${f.path} (${f.sizeMb} MB)`).join('\n')
}