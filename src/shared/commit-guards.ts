
export const GITHUB_FILE_LIMIT_MB = 100

export function isHookFailure(message: string): boolean {
  return (
    /\bhooks?\b/i.test(message) ||
    /\b(pre-commit|post-commit|post-checkout|post-merge|commit-msg|pre-push|pre-rebase|prepare-commit-msg)\b/i.test(
      message
    )
  )
}

export function formatLargeFiles(
  files: ReadonlyArray<{ path: string; sizeMb: number }>
): string {
  return files.map(f => `${f.path} (${f.sizeMb} MB)`).join('\n')
}