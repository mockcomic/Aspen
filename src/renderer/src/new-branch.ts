export function branchStartLabel(branch: string | undefined): string {
  if (branch === undefined || branch.length === 0 || branch === '(detached)') {
    return 'HEAD'
  }
  return branch
}

export function newBranchStartPoint(
  base: string,
  branch: string | undefined
): string | undefined {
  if (base === 'HEAD' || base === '(detached)') return undefined
  if (base === branchStartLabel(branch)) return undefined
  return base
}

export function commitChoiceVisible(commitBase: string, filter: string): boolean {
  const needle = filter.toLowerCase().trim()
  if (needle.length === 0) return true
  return `commit ${commitBase}`.toLowerCase().includes(needle)
}
