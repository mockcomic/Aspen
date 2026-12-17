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

export function splitRemoteRef(
  ref: string,
  remotes: ReadonlyArray<string>
): { readonly name: string; readonly remote?: string } {
  const known = new Set(remotes.filter(remote => remote.length > 0))
  const slash = ref.indexOf('/')
  if (slash > 0) {
    const head = ref.slice(0, slash)
    if (known.has(head)) {
      return { name: ref.slice(slash + 1), remote: head }
    }
  }
  return { name: ref }
}

export function forgeLabel(remoteUrl: string | null | undefined): string {
  if (remoteUrl === null || remoteUrl === undefined || remoteUrl.trim().length === 0) {
    return 'GitHub'
  }
  const host = remoteUrl.toLowerCase()
  if (host.includes('gitlab')) return 'GitLab'
  if (host.includes('github')) return 'GitHub'
  return 'the web'
}

export function unpushedMarkTitle(status: RepositoryStatus | null): string {
  return status?.upstream === undefined
    ? 'Not on the remote yet — Publish sends it'
    : `Not pushed to ${status.upstream}`
}
