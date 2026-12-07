
import type { ThemeId } from './themes'
import type { AutoFetchMinutes } from './auto-fetch'
import type { AiProviderPublic, AiProviderPatch } from './ai-providers'
import type { CheckoutStrategy } from './checkout'

export type FileStatusKind =
  | 'new'
  | 'modified'
  | 'deleted'
  | 'renamed'
  | 'copied'
  | 'type-changed'
  | 'conflicted'

export interface FileStatus {
  readonly path: string
  readonly oldPath?: string
  readonly indexCode: string
  readonly worktreeCode: string
  readonly kind: FileStatusKind
  readonly staged: boolean
  readonly hasWorktreeChanges: boolean
  readonly untracked: boolean
}

export type IgnoreRequest =
  | { mode: 'file' }
  | { mode: 'name' }
  | { mode: 'extension' }
  | { mode: 'folder' }
  | { mode: 'folderDirect' }
  | { mode: 'rootFolder' }
  | { mode: 'extensionInFolder'; depth: 1 | 2 | 3 | 'any' }
  | { mode: 'allUntracked' }

export interface GitignoreResult {
  readonly appended: ReadonlyArray<string>
  readonly trackedInScope: number
}

export interface WorkflowState {
  readonly merge: boolean
  readonly rebase: boolean
  readonly cherryPick: boolean
  readonly revert: boolean
}

export type WorkflowKind = 'merge' | 'rebase' | 'cherryPick' | 'revert'

export interface RepositoryStatus {
  readonly branch: string
  readonly oid: string
  readonly upstream?: string
  readonly ahead: number
  readonly behind: number
  readonly upstreamGone?: boolean
  readonly detached: boolean
  readonly files: ReadonlyArray<FileStatus>
  readonly conflictCount: number
  readonly inProgress: WorkflowState
}

export interface BranchInfo {
  readonly name: string
  readonly head: string
  readonly current: boolean
  readonly remote?: string
  readonly ahead?: number
  readonly behind?: number
  readonly upstream?: string
  readonly upstreamAhead?: number
  readonly upstreamBehind?: number
  readonly upstreamGone?: boolean
}

export interface BranchList {
  readonly local: ReadonlyArray<BranchInfo>
  readonly remote: ReadonlyArray<BranchInfo>
}

export interface StashEntry {
  readonly index: number
  readonly label: string
  readonly message: string
  readonly description: string
  readonly date: string
  readonly branch: string
}

export interface LogQuery {
  readonly maxCount?: number
  readonly skip?: number
  readonly search?: string
  readonly author?: string
  readonly unpushed?: 'off' | 'only' | 'mark'
}

export interface CommitInfo {
  readonly sha: string
  readonly parents: ReadonlyArray<string>
  readonly authorName: string
  readonly authorEmail: string
  readonly date: string
  readonly summary: string
  readonly body: string
  readonly isMerge: boolean
  readonly unpushed: boolean
  readonly tags: ReadonlyArray<string>
}

export interface TagInfo {
  readonly name: string
  readonly sha: string
  readonly date: string
}

export type ResetMode = 'soft' | 'mixed' | 'hard'

/**
 * What to do with uncommitted changes when a checkout would overwrite them —
 * mirrors GitHub Desktop's UncommittedChangesStrategy.
 */
export type UncommittedChangesStrategy =
  | 'stash-on-current-branch'
  | 'move-to-new-branch'
  | 'ignore'

export interface WorktreeInfo {
  readonly path: string
  readonly head: string
  readonly branch: string | null
  readonly detached: boolean
  readonly locked: boolean
  readonly prunable: boolean
  readonly bare: boolean
  readonly isMain: boolean
}

export interface CompareResult {
  /** Commits the current branch has that the base branch does not. */
  readonly ahead: number
  /** Commits the base branch has that the current branch does not. */
  readonly behind: number
  readonly headCommits: ReadonlyArray<CommitInfo>
  readonly baseCommits: ReadonlyArray<CommitInfo>
  readonly mergeable: 'clean' | 'conflicts' | 'unknown'
}

export interface PullRequestInfo {
  readonly number: number
  readonly title: string
  readonly author: string
  /** The head branch name (e.g. "feature/x"). */
  readonly headRef: string
  /** "owner/name" of the repository the head branch lives in. */
  readonly headRepoFullName: string
  readonly headCloneUrl: string | null
  readonly baseRef: string
  readonly htmlUrl: string
  readonly draft: boolean
  readonly updatedAt: string
  /** null while GitHub is still computing mergeability. */
  readonly mergeable: boolean | null
}

export interface CheckRunInfo {
  readonly name: string
  readonly status: string
  readonly conclusion: string | null
  readonly htmlUrl: string | null
}

export interface IssueInfo {
  readonly number: number
  readonly title: string
  readonly author: string
  readonly htmlUrl: string
  readonly updatedAt: string
  readonly labels: ReadonlyArray<string>
}

export interface IssueComment {
  readonly author: string
  readonly body: string
  readonly createdAt: string
}

export interface IssueDetail {
  readonly number: number
  readonly title: string
  readonly body: string
  readonly author: string
  readonly state: string
  readonly htmlUrl: string
  readonly createdAt: string
  readonly isPullRequest: boolean
  readonly comments: ReadonlyArray<IssueComment>
}

export interface SecretAlertInfo {
  readonly number: number
  readonly secretType: string
  readonly state: string
  readonly htmlUrl: string | null
  readonly createdAt: string
}

export interface CheckoutResult {
  readonly branch: string
  readonly number: number
  readonly title: string
}

export interface RulesetInfo {
  readonly id: number
  readonly name: string
  /** 'branch' or 'tag'. */
  readonly target: string
  /** 'active', 'evaluate' or 'disabled'. */
  readonly enforcement: string
}

export interface Repository {
  readonly id: string
  readonly path: string
  readonly name: string
  /** Display-name override (GD's repository alias). */
  readonly alias?: string
}

/** A working-tree file above GitHub's per-file push limit. */
export interface LargeFile {
  readonly path: string
  readonly sizeMb: number
}

/** Result of the install-git availability probe (GD's ui/install-git). */
export interface GitAvailability {
  readonly available: boolean
  readonly version: string | null
}

/** Git LFS probe for a repository (GD's lib/git/lfs.ts). */
export interface LfsStatus {
  readonly hasAttributes: boolean
  readonly installed: boolean
  readonly version: string | null
}

export interface ManagedRepository extends Repository {
  readonly missing: boolean
}

export interface AddRepositoriesResult {
  readonly added: ReadonlyArray<Repository>
  readonly skipped: ReadonlyArray<Repository>
  readonly failed: ReadonlyArray<{ path: string; error: string }>
}

export interface RepoScanOutcome {
  readonly added: ReadonlyArray<Repository>
  readonly removed: ReadonlyArray<Repository>
}

export interface RemoveRepositoriesResult {
  readonly removed: number
  readonly trashFailed: ReadonlyArray<{ path: string; error: string }>
}

export interface RepoSummary {
  readonly branch: string | null
  readonly dirty: number
  readonly conflicts: number
  readonly ahead: number
  readonly behind: number
  readonly hasUpstream: boolean
  readonly upstream?: string
  readonly upstreamGone?: boolean
  readonly lastCommitAt: string | null
  readonly unreadable: boolean
}

export interface RepoSummaryEntry {
  readonly path: string
  readonly summary: RepoSummary
}

export interface GeneratedCommitMessage {
  readonly title: string
  readonly description: string
}


export interface MergeQuestion {
  readonly id: string
  readonly prompt: string
  readonly options?: ReadonlyArray<string>
}

export interface MergeAnswer {
  readonly questionId: string
  readonly answer: string
}

export interface MergeExchange {
  readonly questions: ReadonlyArray<MergeQuestion>
  readonly answers: ReadonlyArray<MergeAnswer>
}

export type AiMergeOutcome =
  | { readonly kind: 'ask'; readonly questions: ReadonlyArray<MergeQuestion> }
  | { readonly kind: 'resolved'; readonly summary: string }

export interface GitConfigInfo {
  readonly name: string | null
  readonly email: string | null
}

export type GitHubTarget =
  | { readonly kind: 'repo' }
  | { readonly kind: 'branch'; readonly branch: string }
  | { readonly kind: 'commit'; readonly sha: string }
  | { readonly kind: 'compare'; readonly branch: string; readonly base: string }
  | { readonly kind: 'issue' }

export interface ExternalApp {
  readonly id: string
  readonly label: string
  readonly kind: 'files' | 'editor'
}

export interface TerminalSessionInfo {
  readonly id: string
  readonly shellLabel: string
  readonly fresh: boolean
}

export interface PublicSettings {
  readonly ai: {
    readonly baseUrl: string
    readonly model: string
    readonly customInstructions: string
    readonly hasApiKey: boolean
    readonly providers: ReadonlyArray<AiProviderPublic>
    readonly selectedProviderId: string | null
  }
  readonly accounts: {
    readonly hasGitHubClientId: boolean
    readonly hasGitLabClientId: boolean
  }
  readonly confirmOverrideWithGeneratedMessage: boolean
  readonly autoRefresh: boolean
  readonly autoFetchMinutes: AutoFetchMinutes
  readonly theme: ThemeId
  readonly autoUpdateChecks: boolean
  readonly scanFolder: string
  readonly hintsEnabled: boolean
  readonly alwaysShowWorktrees: boolean
  readonly pushAfterCommit: boolean
  readonly showCommitLengthWarning: boolean
  readonly commitSpellcheck: boolean
  readonly hideWhitespaceInDiff: boolean
  readonly diffTabSize: number
  readonly absoluteDates: boolean
  readonly notificationsEnabled: boolean
  readonly repositoryIndicators: boolean
  readonly useGitCredentialManager: boolean
  readonly useSystemOpenSsh: boolean
  readonly firstRunSeen: boolean
  readonly confirmForcePush: boolean
  readonly confirmDiscard: boolean
  readonly confirmRemoveFromDisk: boolean
  readonly defaultBranch: string
  readonly terminalShell: string
  readonly alwaysUseAiForConflicts: boolean
  readonly copilotAppPath: string
  readonly customEditorPath: string
  readonly thankYouSeen: boolean
  readonly checkoutStrategy: CheckoutStrategy
}

export interface SettingsPatch {
  readonly ai?: {
    readonly baseUrl?: string
    readonly model?: string
    readonly customInstructions?: string
    readonly apiKey?: string
    readonly providers?: ReadonlyArray<AiProviderPatch>
    readonly selectedProviderId?: string | null
  }
  readonly accounts?: {
    readonly githubClientId?: string
    readonly gitlabClientId?: string
  }
  readonly confirmOverrideWithGeneratedMessage?: boolean
  readonly autoRefresh?: boolean
  readonly autoFetchMinutes?: AutoFetchMinutes
  readonly theme?: ThemeId
  readonly autoUpdateChecks?: boolean
  readonly scanFolder?: string
  readonly hintsEnabled?: boolean
  readonly alwaysShowWorktrees?: boolean
  readonly pushAfterCommit?: boolean
  readonly showCommitLengthWarning?: boolean
  readonly commitSpellcheck?: boolean
  readonly hideWhitespaceInDiff?: boolean
  readonly diffTabSize?: number
  readonly absoluteDates?: boolean
  readonly notificationsEnabled?: boolean
  readonly repositoryIndicators?: boolean
  readonly useGitCredentialManager?: boolean
  readonly useSystemOpenSsh?: boolean
  readonly firstRunSeen?: boolean
  readonly confirmForcePush?: boolean
  readonly confirmDiscard?: boolean
  readonly confirmRemoveFromDisk?: boolean
  readonly defaultBranch?: string
  readonly terminalShell?: string
  readonly alwaysUseAiForConflicts?: boolean
  readonly copilotAppPath?: string
  readonly customEditorPath?: string
  readonly thankYouSeen?: boolean
  readonly checkoutStrategy?: CheckoutStrategy
}

export interface CoAuthor {
  readonly name: string
  readonly email: string
}

export interface DiffCheck {
  /** 1-based line number in the new version of the file. */
  readonly line: number
  readonly message: string
}


export type AccountProvider = 'github' | 'gitlab'

export type AccountAuthKind = 'oauth' | 'pat'

export interface AccountInfo {
  readonly id: string
  readonly provider: AccountProvider
  readonly apiBase: string
  readonly login: string
  readonly displayName: string
  readonly avatarUrl: string | null
  readonly email?: string | null
  readonly authKind: AccountAuthKind
}

export interface RemoteRepository {
  readonly accountId: string
  readonly fullName: string
  readonly name: string
  readonly isPrivate: boolean
  readonly cloneUrl: string
  readonly sshUrl: string | null
  readonly webUrl: string
  readonly defaultBranch: string | null
  readonly pushedAt: string | null
  readonly description: string | null
}

export interface RemoteRepoPage {
  readonly items: ReadonlyArray<RemoteRepository>
  readonly nextCursor: string | null
}

export interface ProviderOwner {
  readonly name: string
  readonly displayName: string
  readonly kind: 'user' | 'organization' | 'group'
}

export interface CreateRepoRequest {
  readonly owner: string
  readonly name: string
  readonly description: string
  readonly isPrivate: boolean
}

export interface ForkPreflight {
  readonly parentFullName: string
  readonly parentWebUrl: string
  readonly accounts: ReadonlyArray<AccountInfo>
}

export type RemoteRepoSort = 'pushed' | 'created' | 'name'

export interface RemoteRepoQuery {
  readonly search?: string
  readonly cursor?: string | null
  readonly perPage?: number
  readonly sort?: RemoteRepoSort
}

export type SignInChallenge =
  | {
      readonly kind: 'github-device'
      readonly requestId: string
      readonly userCode: string
      readonly verificationUrl: string
      readonly expiresAt: number
      readonly intervalMs: number
    }
  | {
      readonly kind: 'gitlab-browser'
      readonly requestId: string
      readonly authorizeUrl: string
    }

export interface AccountSyncReport {
  readonly accounts: AccountInfo[]
  readonly signedOut: ReadonlyArray<{
    readonly login: string
    readonly provider: AccountProvider
  }>
}

export type SignInStatus =
  | { readonly status: 'pending' }
  | { readonly status: 'signed-in'; readonly account: AccountInfo }
  | { readonly status: 'failed'; readonly message: string }

export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: string }

export type PreviewKind = 'image' | 'video' | 'audio' | 'model'

export interface PreviewResource {
  readonly path: string
  readonly byteLength: number
  readonly data: ArrayBuffer
}

export interface FilePreview {
  readonly kind: PreviewKind
  readonly mime: string
  readonly byteLength: number
  readonly data?: ArrayBuffer
  readonly resources?: ReadonlyArray<PreviewResource>
  readonly resourcesTruncated?: boolean
}
