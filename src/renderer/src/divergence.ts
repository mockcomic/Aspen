import type { BranchInfo, RepositoryStatus } from '../../shared/models'


export function commits(n: number): string {
  return `${n} commit${n === 1 ? '' : 's'}`
}

export function divergenceSentence(ahead: number, behind: number): string {
  const parts: string[] = []
  if (behind > 0) parts.push(`${commits(behind)} behind`)
  if (ahead > 0)
    parts.push(parts.length > 0 ? `${ahead} ahead` : `${commits(ahead)} ahead`)
  return parts.length > 0 ? parts.join(' · ') : 'in sync'
}

export function divergenceTitleSuffix(branch: BranchInfo): string {
  const { ahead, behind } = branch
  if (ahead === undefined || behind === undefined) return ''
  if (ahead === 0 && behind === 0) return ''
  return ` — ${divergenceSentence(ahead, behind)}`
}

export function branchAriaLabel(branch: BranchInfo): string {
  const parts = [
    branch.remote === undefined
      ? branch.name
      : `${branch.remote}/${branch.name}`
  ]
  if (branch.current) parts.push('current branch')
  const suffix = divergenceTitleSuffix(branch)
  if (suffix.length > 0) parts.push(suffix.slice(3))
  if (branch.upstreamGone === true && branch.upstream !== undefined)
    parts.push(`upstream ${branch.upstream} deleted on the remote`)
  return parts.join(' — ')
}

export function unpushedMarkTitle(status: RepositoryStatus | null): string {
  return status?.upstream === undefined
    ? 'Not on the remote yet — Publish sends it'
    : `Not pushed to ${status.upstream}`
}
