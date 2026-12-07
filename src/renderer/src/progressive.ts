import type { PublicSettings, RepositoryStatus } from '../../shared/models'
import { commits } from './divergence'


export type SyncVerb = 'fetch' | 'pull' | 'push' | 'sync'

export function syncVerb(
  status: RepositoryStatus | null,
  pushNeedsPull = false
): SyncVerb {
  if (status === null) return 'fetch'
  if (status.upstreamGone === true) return 'push'
  if (pushNeedsPull || ((status.behind ?? 0) > 0 && (status.ahead ?? 0) > 0))
    return 'sync'
  if ((status.behind ?? 0) > 0) return 'pull'
  if ((status.ahead ?? 0) > 0 || status.upstream === undefined) return 'push'
  return 'fetch'
}

export function showStagedBadges(status: RepositoryStatus | null): boolean {
  if (status === null) return false
  return status.files.some(f => f.staged)
}

export function aiLooksUnconfigured(settings: PublicSettings | null): boolean {
  if (settings === null) return false
  // A selected BYOK provider overrides the legacy fields (mirrors the
  // main process's getAiConfig resolution), so judge it by its own parts.
  const selected = settings.ai.selectedProviderId
  if (selected !== null && selected.length > 0) {
    const provider = settings.ai.providers.find(p => p.id === selected)
    if (provider !== undefined) {
      return (
        provider.baseUrl.trim().length === 0 ||
        provider.model.trim().length === 0 ||
        !provider.hasKey
      )
    }
  }
  const base = settings.ai.baseUrl.trim()
  if (base.length === 0) return true
  return !settings.ai.hasApiKey && base.startsWith('https://api.openai.com')
}

export interface UnpushedStory {
  readonly count: number
  readonly title: string
  readonly emptyTitle: string
  readonly emptyHint: string
}

export function outboxEarned(
  status: RepositoryStatus | null,
  hasRemote: boolean
): boolean {
  if (
    status === null ||
    !hasRemote ||
    status.detached ||
    status.oid.length === 0 ||
    status.oid.startsWith('(')
  ) {
    return false
  }
  if (status.upstreamGone === true) return true
  if (status.upstream !== undefined) return (status.ahead ?? 0) > 0
  return true
}

export function unpushedStory(
  status: RepositoryStatus | null,
  markedOnPage: number
): UnpushedStory {
  const nothing = 'Nothing to push'
  if (status === null) {
    return {
      count: 0,
      title: 'Loading repository status…',
      emptyTitle: nothing,
      emptyHint: 'Loading repository status…'
    }
  }
  const branch = status.branch
  const upstream = status.upstream
  if (status.detached) {
    return {
      count: markedOnPage,
      title:
        'A detached HEAD tracks no branch — these commits are on no remote yet',
      emptyTitle: nothing,
      emptyHint: 'Every commit reachable from here is already on the remote.'
    }
  }
  if (upstream === undefined) {
    return {
      count: markedOnPage,
      title: `${branch} is not on the remote yet — its commits are unpushed until you Publish`,
      emptyTitle: nothing,
      emptyHint: `Every commit here is already on the remote — Publish only creates ${branch} on it.`
    }
  }
  if (status.upstreamGone === true) {
    return {
      count: markedOnPage,
      title: `The remote branch ${upstream} was deleted — Push republishes ${branch} with these commits`,
      emptyTitle: nothing,
      emptyHint: `Every commit here is already on the remote — Push recreates ${upstream}.`
    }
  }
  const ahead = status.ahead ?? 0
  const behind = status.behind ?? 0
  if (ahead > 0) {
    return {
      count: ahead,
      title: `List only the ${commits(ahead)} waiting to be pushed to ${upstream}`,
      emptyTitle: nothing,
      emptyHint: `${branch} is up to date with ${upstream}.`
    }
  }
  if (behind > 0) {
    return {
      count: 0,
      title: `Nothing is waiting to be pushed — ${upstream} has ${commits(behind)} to pull first`,
      emptyTitle: nothing,
      emptyHint: `${branch} is ${commits(behind)} behind ${upstream} — Pull brings them down first.`
    }
  }
  return {
    count: 0,
    title: `Nothing is waiting to be pushed — ${branch} is up to date with ${upstream}`,
    emptyTitle: nothing,
    emptyHint: `${branch} is up to date with ${upstream}.`
  }
}

/**
 * First-run gate: GitHub Desktop shows its terms-and-conditions dialog
 * before the welcome flow. Settings not loaded yet → nothing to show.
 */
export function firstRunStep(
  settings: { readonly firstRunSeen: boolean } | null | undefined
): 'terms' | null {
  if (settings === undefined || settings === null) return null
  return settings.firstRunSeen ? null : 'terms'
}
