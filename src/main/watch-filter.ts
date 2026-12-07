
export const IGNORED_SEGMENTS: ReadonlyArray<string> = [
  '/.git/logs/',
  '/.git/objects/',
  '/node_modules/'
]

export const SIGNIFICANT_GIT_FILES: ReadonlySet<string> = new Set([
  'HEAD',
  'index',
  'MERGE_HEAD',
  'CHERRY_PICK_HEAD',
  'REVERT_HEAD',
  'ORIG_HEAD'
])

export function shouldIgnore(_repoPath: string, relativePath: string): boolean {
  const normalized = relativePath.replace(/[\\/]/g, '/')
  const withSeparators = `/${normalized}/`

  for (const ignored of IGNORED_SEGMENTS) {
    if (withSeparators.includes(ignored)) return true
  }

  const gitPrefix = `.git/`
  if (!normalized.startsWith(gitPrefix)) return false

  const base = normalized.slice(gitPrefix.length)
  const topLevel = base.split('/').pop() ?? ''
  if (SIGNIFICANT_GIT_FILES.has(topLevel)) return false
  if (base.startsWith('refs/')) return false
  if (base === 'rebase-merge' || base.startsWith('rebase-merge/')) return false
  if (base === 'rebase-apply' || base.startsWith('rebase-apply/')) return false
  return true
}
