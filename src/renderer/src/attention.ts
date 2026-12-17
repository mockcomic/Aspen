
import type {
  AccountProvider,
  RepositoryStatus,
  WorkflowKind,
  WorkflowState
} from '../../shared/models'

export type AttentionNoticeId = 'push-rejected' | 'update-available' | 'auth-revoked'

export interface AttentionAction {
  readonly label: string
  readonly onClick: () => void
  readonly primary?: boolean
  readonly danger?: boolean
}

export type AttentionRequest =
  | {
      readonly kind: 'conflicts'
      readonly title: string
      readonly cause?: string
    }
  | {
      readonly kind: 'notice'
      readonly id: AttentionNoticeId
      readonly title: string
      readonly message: string
      readonly dismissLabel: string
      readonly actions: ReadonlyArray<AttentionAction>
    }

export function workflowNoun(kind: WorkflowKind): string {
  switch (kind) {
    case 'merge':
      return 'merge'
    case 'rebase':
      return 'rebase'
    case 'revert':
      return 'revert'
    case 'cherryPick':
      return 'cherry-pick'
  }
}

export function workflowKindOf(inProgress: WorkflowState): WorkflowKind | null {
  if (inProgress.rebase) return 'rebase'
  if (inProgress.merge) return 'merge'
  if (inProgress.revert) return 'revert'
  if (inProgress.cherryPick) return 'cherryPick'
  return null
}

export function conflictedPaths(status: RepositoryStatus): ReadonlyArray<string> {
  return status.files.filter(f => f.kind === 'conflicted').map(f => f.path)
}

export function conflictSignature(paths: ReadonlyArray<string>): string {
  return [...paths].sort().join('\n')
}

export function conflictsAttention(
  status: RepositoryStatus,
  cause?: string
): AttentionRequest {
  const known = cause !== undefined && cause.length > 0 ? cause : null
  const kind = workflowKindOf(status.inProgress)
  const title =
    known !== null
      ? `${known} stopped on conflicts`
      : kind !== null
        ? `Resolve the conflicts to finish the ${workflowNoun(kind)}`
        : status.conflictCount === 1
          ? 'One file is conflicted'
          : `${status.conflictCount} files are conflicted`
  return {
    kind: 'conflicts',
    title,
    ...(known !== null ? { cause: known } : {})
  }
}

export function mergeAttentionCause(source: string, target: string): string {
  return `Merging "${source}" into "${target}"`
}

export function pullAttentionCause(branch: string): string {
  return `Pulling into "${branch}"`
}

export function pushRejectedAttention(pullAndPush: () => void): AttentionRequest {
  return {
    kind: 'notice',
    id: 'push-rejected',
    title: 'Push rejected — the remote moved ahead',
    message:
      'The remote branch has commits you do not have locally. ' +
      'Pull first, then push again.',
    dismissLabel: 'Later',
    actions: [{ label: 'Pull & Push', primary: true, onClick: pullAndPush }]
  }
}

export function authRevokedAttention(
  accounts: ReadonlyArray<{ login: string; provider: AccountProvider }>,
  signIn: () => void
): AttentionRequest {
  const who = accounts
    .map(
      a =>
        `${
          a.provider === 'github'
            ? 'GitHub'
            : a.provider === 'gitlab'
              ? 'GitLab'
              : a.provider === 'gitea'
                ? 'Gitea'
                : 'Bitbucket'
        } · ${a.login}`
    )
    .join(' and ')
  return {
    kind: 'notice',
    id: 'auth-revoked',
    title: 'Signed out',
    message: `${who} no longer accepts the stored token. Sign in again to restore hosted fetch, push and repository features.`,
    dismissLabel: 'Later',
    actions: [{ label: 'Sign in', primary: true, onClick: signIn }]
  }
}

export function updateAvailableAttention(
  version: string | null,
  openReleases: () => void
): AttentionRequest {
  return {
    kind: 'notice',
    id: 'update-available',
    title: 'Update available',
    message: `Aspen ${version ?? 'a newer version'} is available — download it from the releases page.`,
    dismissLabel: 'Later',
    actions: [{ label: 'Open releases', primary: true, onClick: openReleases }]
  }
}
