/**
 * Data models shared between main and renderer.
 *
 * These mirror the shapes observed in GitHub Desktop's shipped
 * `app/src/models/*` modules (status entries, diffs, commits, commit
 * messages), simplified for this clone.
 */

import type { ThemeId } from './themes'
import type { AutoFetchMinutes } from './auto-fetch'

/** UI-facing classification of a file's git status. */
export type FileStatusKind =
  | 'new' // untracked or added in index
  | 'modified'
  | 'deleted'
  | 'renamed'
  | 'copied'
  | 'type-changed'
  | 'conflicted'

export interface FileStatus {
  /** Repository-relative path (forward slashes). */
  readonly path: string
  /** For renames/copies, the original path. */
  readonly oldPath?: string
  /** Index-vs-HEAD code (porcelain v2 X field). */
  readonly indexCode: string
  /** Worktree-vs-index code (porcelain v2 Y field). */
  readonly worktreeCode: string
  readonly kind: FileStatusKind
  /** True when the file has staged changes (X != '.'). */
  readonly staged: boolean
  /** True when the file has uncommitted worktree changes (Y != '.'). */
  readonly hasWorktreeChanges: boolean
  /** True when the file is untracked ('??'). */
  readonly untracked: boolean
}

/**
 * What the context menu's Ignore submenu asked for. Rules are always written
 * to the repository-root `.gitignore`; `extensionInFolder` limits how many
 * directory levels below the containing folder the rule reaches.
 */
export type IgnoreRequest =
  /** Exact repo-relative path (directories get a trailing `/`). */
  | { mode: 'file' }
  /** Basename rule with no directory part — matches at any depth. */
  | { mode: 'name' }
  /** `*.ext` basename rule — matches at any depth. */
  | { mode: 'extension' }
  /** `<dir>/` — the containing folder and its whole subtree. */
  | { mode: 'folder' }
  /** `<dir>/*` — direct children; a matched subdirectory hides its contents. */
  | { mode: 'folderDirect' }
  /** `<firstSegment>/` — the repo-root-level folder containing the path. */
  | { mode: 'rootFolder' }
  /**
   * `*.ext` scoped to the containing folder: depth 1 covers the folder
   * itself, depth n adds one wildcard directory per level (cumulative
   * rules), `'any'` uses the `dir/ext-glob` doublestar form.
   */
  | { mode: 'extensionInFolder'; depth: 1 | 2 | 3 | 'any' }
  /** Every currently untracked path from the working-tree status. */
  | { mode: 'allUntracked' }

/** Outcome of an addToGitignore request. */
export interface GitignoreResult {
  /** Rules newly written; empty when every rule was already present. */
  readonly appended: ReadonlyArray<string>
  /**
   * Tracked files inside the rule's scope. `.gitignore` never hides tracked
   * files, so these stay visible in the changes list until untracked.
   */
  readonly trackedInScope: number
}

/** Which long-running git operation (if any) is paused in the worktree. */
export interface WorkflowState {
  readonly merge: boolean
  readonly rebase: boolean
  readonly cherryPick: boolean
  readonly revert: boolean
}

export type WorkflowKind = 'merge' | 'rebase' | 'cherryPick' | 'revert'

export interface RepositoryStatus {
  /** Branch name, or '(detached)' when detached HEAD. */
  readonly branch: string
  readonly oid: string
  /** e.g. 'origin/main' when tracking an upstream. */
  readonly upstream?: string
  readonly ahead: number
  readonly behind: number
  /**
   * The configured upstream no longer exists on the remote (git's `[gone]`).
   * `upstream` stays set — the name is the fact worth showing — while
   * `ahead`/`behind` are git's zeroes against a ref that is not there, which
   * is why "in sync" would be a lie and this flag exists.
   */
  readonly upstreamGone?: boolean
  readonly detached: boolean
  readonly files: ReadonlyArray<FileStatus>
  /** Files currently carrying merge conflict markers (porcelain `u` records). */
  readonly conflictCount: number
  /** True when MERGE_HEAD / rebase dirs / CHERRY_PICK_HEAD exist. */
  readonly inProgress: WorkflowState
}

export interface BranchInfo {
  readonly name: string
  readonly head: string
  readonly current: boolean
  /** For remote branches: the remote name ('origin'), absent for locals. */
  readonly remote?: string
  /**
   * Commits this branch is ahead of the checked-out branch (branch-only
   * commits). Undefined when no comparison is possible: the current branch
   * itself, a detached HEAD, or a repo without commits yet.
   */
  readonly ahead?: number
  /** Commits the checked-out branch has that this branch lacks. */
  readonly behind?: number
  /** Tracking upstream ref name ('origin/main'), when the branch has one. */
  readonly upstream?: string
  /**
   * Ahead/behind of the tracking upstream from `%(upstream:track)`.
   * Undefined when the branch tracks nothing or its upstream is gone.
   */
  readonly upstreamAhead?: number
  readonly upstreamBehind?: number
  /** True when `%(upstream:track)` read `[gone]`: the tracked ref is deleted. */
  readonly upstreamGone?: boolean
}

/** Local + remote branches, as returned by the getBranches channel. */
export interface BranchList {
  readonly local: ReadonlyArray<BranchInfo>
  readonly remote: ReadonlyArray<BranchInfo>
}

/** A single `git stash` entry. */
export interface StashEntry {
  /** Zero-based index; used to build the `stash@{n}` ref. */
  readonly index: number
  /** The `stash@{n}` label as git prints it. */
  readonly label: string
  /** The stash subject, e.g. `On main: my changes`. */
  readonly message: string
  /** The stash commit-message body (paragraphs after the subject); empty
   *  when the stash carries only a subject — every pre-existing stash. */
  readonly description: string
  /** ISO 8601 commit date of the stash commit. */
  readonly date: string
  /** Branch the stash was created on. */
  readonly branch: string
}

/** Filters/paging for the commit log. */
export interface LogQuery {
  readonly maxCount?: number
  readonly skip?: number
  /** Case-insensitive substring match on the commit message. */
  readonly search?: string
  /** Case-insensitive substring match on author name or email. */
  readonly author?: string
  /**
   * How the outgoing set participates in this call. `'only'` restricts the
   * walk to commits the remote does not have (git decides, so the list can
   * never disagree with the ahead count the Push verb wears); `'mark'` walks
   * everything but still answers {@link CommitInfo.unpushed} per row, which is
   * what the badge on an ordinary history list needs; the default `'off'` asks
   * nothing extra, so the repository hub's one-row log stays a single
   * subprocess. See `unpushedRange` in src/main/git/log.ts for the three branch
   * states and the range each one gets.
   */
  readonly unpushed?: 'off' | 'only' | 'mark'
}

export interface CommitInfo {
  readonly sha: string
  readonly parents: ReadonlyArray<string>
  readonly authorName: string
  readonly authorEmail: string
  /** ISO 8601 author date. */
  readonly date: string
  readonly summary: string
  readonly body: string
  readonly isMerge: boolean
  /**
   * The remote does not have this commit yet — the same measurement as
   * {@link RepositoryStatus.ahead}, computed per log call rather than inferred
   * from a row's position in a possibly filtered list. Answered when the query
   * asked for it (`unpushed: 'only' | 'mark'`); a plain query does not pay the
   * walk and reports false, so a false is only ever "not waiting on you",
   * never a claim about what the hosting site shows right now.
   */
  readonly unpushed: boolean
}

export interface Repository {
  readonly id: string
  readonly path: string
  readonly name: string
}

/**
 * A repository as shown in the repository manager: every stored entry plus a
 * computed `missing` flag for folders that no longer exist on disk. (The
 * stored shape in settings.json stays a plain {@link Repository}.)
 */
export interface ManagedRepository extends Repository {
  readonly missing: boolean
}

/** Per-item outcome of a bulk `addRepositories` call. */
export interface AddRepositoriesResult {
  readonly added: ReadonlyArray<Repository>
  /** Folders already present in the list (not an error). */
  readonly skipped: ReadonlyArray<Repository>
  /** Folders rejected (typically: not a git repository). */
  readonly failed: ReadonlyArray<{ path: string; error: string }>
}

/**
 * What one watch-folder pass did to the repository list: git repos found in
 * the watched folder that were added, and formerly-watched entries whose
 * folders left the watch folder (moved, trashed, or no longer git repos) that
 * were dropped from the list. Also pushed main → renderer when a background
 * rescan changes the list without the renderer asking.
 */
export interface RepoScanOutcome {
  readonly added: ReadonlyArray<Repository>
  readonly removed: ReadonlyArray<Repository>
}

/** Outcome of a bulk `removeRepositories` call. */
export interface RemoveRepositoriesResult {
  /** How many entries left the settings list. */
  readonly removed: number
  /** Folders that stayed on disk because trashing them failed. */
  readonly trashFailed: ReadonlyArray<{ path: string; error: string }>
}

/**
 * Live git truth for one repository row in the repository manager hub.
 * Produced by the `getRepoSummaries` channel; never guessed — a folder whose
 * git commands fail reports `unreadable` with empty cells instead of zeroes.
 */
export interface RepoSummary {
  /** Branch name ('(detached)' when detached HEAD); null when unreadable. */
  readonly branch: string | null
  /** Changed files in the working tree (porcelain records). */
  readonly dirty: number
  /** Files currently carrying conflict markers. */
  readonly conflicts: number
  /** Commits the checked-out branch is ahead of its upstream. */
  readonly ahead: number
  /** Commits the checked-out branch is behind its upstream. */
  readonly behind: number
  /** False when the branch tracks no upstream (push would set one). */
  readonly hasUpstream: boolean
  /** The tracked upstream ref name ('origin/main'), when the branch has one. */
  readonly upstream?: string
  /**
   * The tracked upstream ref no longer exists on the remote (git's `[gone]`).
   * Only meaningful with `hasUpstream`; the counts beside it are zeroes git
   * could not compare, not evidence of a branch in sync.
   */
  readonly upstreamGone?: boolean
  /** ISO 8601 date of the tip commit; null when the repo has no commits. */
  readonly lastCommitAt: string | null
  readonly unreadable: boolean
}

export interface RepoSummaryEntry {
  readonly path: string
  readonly summary: RepoSummary
}

/** Result contract returned by the AI commit-message agent. */
export interface GeneratedCommitMessage {
  readonly title: string
  readonly description: string
}

// ---------------------------------------------------------------------------
// AI merge agent — resolving a conflicted file, asking when unsure.

/** One clarifying question the merge agent asks before it will decide. */
export interface MergeQuestion {
  readonly id: string
  readonly prompt: string
  /** Optional suggested answers the dialog offers as one-click choices. */
  readonly options?: ReadonlyArray<string>
}

/** The user's reply to one {@link MergeQuestion}. */
export interface MergeAnswer {
  readonly questionId: string
  readonly answer: string
}

/** One completed ask/answer round, replayed to the model on follow-up calls. */
export interface MergeExchange {
  readonly questions: ReadonlyArray<MergeQuestion>
  readonly answers: ReadonlyArray<MergeAnswer>
}

/**
 * What one `aiResolveConflict` call produced: either the agent is still
 * unsure and returns its questions, or it merged — in which case main has
 * already written the merged file to disk and staged it.
 */
export type AiMergeOutcome =
  | { readonly kind: 'ask'; readonly questions: ReadonlyArray<MergeQuestion> }
  | { readonly kind: 'resolved'; readonly summary: string }

export interface GitConfigInfo {
  readonly name: string | null
  readonly email: string | null
}

/** What "View on GitHub" should link to. */
export type GitHubTarget =
  | { readonly kind: 'repo' }
  | { readonly kind: 'branch'; readonly branch: string }
  | { readonly kind: 'commit'; readonly sha: string }
  | { readonly kind: 'compare'; readonly branch: string; readonly base: string }

/**
 * One launchable target in the "Open in" strip button, detected at runtime by
 * the main process (src/main/external-apps.ts). An app is only ever listed
 * when its probe actually found it on this machine — never assumed, so a row
 * in the dropdown is never a dead click.
 */
export interface ExternalApp {
  /** Catalog key (e.g. 'code', 'cursor', 'files'); the launch allowlist. */
  readonly id: string
  /** Display name, e.g. 'Visual Studio Code'. */
  readonly label: string
  /** OS file manager vs. a source editor; also drives popover grouping. */
  readonly kind: 'files' | 'editor'
}

/**
 * A live integrated-terminal session, created by the main process when the
 * panel opens (src/main/terminal.ts). The renderer addresses every later
 * write/resize/kill and both push channels by `id`, so a panel that was
 * already closed simply stops being listened to — main ignores unknown ids.
 */
export interface TerminalSessionInfo {
  /** Opaque main-side session id. */
  readonly id: string
  /** Shell display name for the panel title (e.g. 'PowerShell 7', 'zsh'). */
  readonly shellLabel: string
  /**
   * True when this is a brand-new PTY. `terminalAttach` returns `false` when
   * it re-bound a panel to a shell that was still running (a repo switch came
   * back), so a Scripts-desk command must not be typed a second time onto a
   * shell that is already executing it. `terminalStart` is always fresh.
   */
  readonly fresh: boolean
}

/** Public (renderer-visible) settings. Tokens (AI + accounts) never leave main. */
export interface PublicSettings {
  readonly ai: {
    readonly baseUrl: string
    readonly model: string
    readonly customInstructions: string
    readonly hasApiKey: boolean
  }
  /**
   * Whether the code-based sign-in can start immediately per provider.
   * GitHub's one-time device-code flow and GitLab's OAuth PKCE both need an
   * app client id (see providers/config.ts); without one the buttons still
   * work — they open the sign-in panel's one-step setup that asks for the
   * id — and token sign-in is always offered.
   */
  readonly accounts: {
    readonly hasGitHubClientId: boolean
    readonly hasGitLabClientId: boolean
  }
  readonly confirmOverrideWithGeneratedMessage: boolean
  readonly autoRefresh: boolean
  /**
   * Cadence of the automatic `git fetch` against the *selected* repository
   * (minutes; 0 = manual only), plus the one fetch that fires when the
   * selection changes. Background work never merges anything: a fetch updates
   * the remote-tracking refs the counts and the Pull verb read, and stops
   * there. See src/shared/auto-fetch.ts for the rules.
   */
  readonly autoFetchMinutes: AutoFetchMinutes
  readonly theme: ThemeId
  /**
   * Silent GitHub Releases check a few seconds after launch (packaged runs
   * only). The Help → "Check for updates…" item works regardless; this
   * switch only governs the automatic pass — and with it, the background
   * download of a found update on self-updating builds.
   */
  readonly autoUpdateChecks: boolean
  /**
   * Folder whose direct child git repos Aspen keeps its list in step with
   * (see src/main/repo-scan.ts). '' = watching is off.
   */
  readonly scanFolder: string
  /**
   * One-time coaching affordances for people new to git (the queue's
   * 3-step banner, the tray's tick-a-file hint, the Generate → Preferences
   * redirect). Dismissed states live in renderer localStorage; this switch
   * turns the whole class of hints on and off.
   */
  readonly hintsEnabled: boolean
}

export interface SettingsPatch {
  readonly ai?: {
    readonly baseUrl?: string
    readonly model?: string
    readonly customInstructions?: string
    /** undefined = leave unchanged, '' = clear. */
    readonly apiKey?: string
  }
  readonly accounts?: {
    /** undefined = leave unchanged, '' = clear. */
    readonly githubClientId?: string
    /** undefined = leave unchanged, '' = clear. */
    readonly gitlabClientId?: string
  }
  readonly confirmOverrideWithGeneratedMessage?: boolean
  readonly autoRefresh?: boolean
  /** undefined = leave unchanged; 0 = stop automatic fetching. */
  readonly autoFetchMinutes?: AutoFetchMinutes
  readonly theme?: ThemeId
  readonly autoUpdateChecks?: boolean
  /** undefined = leave unchanged, '' = stop watching a folder. */
  readonly scanFolder?: string
  readonly hintsEnabled?: boolean
}

// ---------------------------------------------------------------------------
// Hosted accounts (GitHub / GitLab) — sign in, browse, clone.

export type AccountProvider = 'github' | 'gitlab'

/** How the account's token authenticates API calls and git retries. */
export type AccountAuthKind = 'oauth' | 'pat'

/** One signed-in account as the renderer sees it — never carries a token. */
export interface AccountInfo {
  readonly id: string
  readonly provider: AccountProvider
  /** API root, e.g. https://api.github.com or https://gitlab.example.com. */
  readonly apiBase: string
  readonly login: string
  readonly displayName: string
  readonly avatarUrl: string | null
  /**
   * Commit-worthy account email learned at sign-in / the identity refresh
   * (GitHub: primary verified, else the noreply alias). Old rows written
   * before this field existed read back as undefined — every reader treats
   * missing exactly like null.
   */
  readonly email?: string | null
  readonly authKind: AccountAuthKind
}

/** A repository on a hosted account, shaped identically for both providers. */
export interface RemoteRepository {
  readonly accountId: string
  /** `owner/repo` (GitHub) or `group/sub/project` (GitLab). */
  readonly fullName: string
  readonly name: string
  readonly isPrivate: boolean
  /** HTTPS clone URL — what the Clone verb passes to `git clone`. */
  readonly cloneUrl: string
  readonly sshUrl: string | null
  readonly webUrl: string
  readonly defaultBranch: string | null
  /** ISO 8601 last-push date; null when the provider reports none. */
  readonly pushedAt: string | null
  readonly description: string | null
}

export interface RemoteRepoPage {
  readonly items: ReadonlyArray<RemoteRepository>
  /** Opaque cursor for the next page (provider page number); null at the end. */
  readonly nextCursor: string | null
}

/**
 * A place an account can create a repository: the account itself, plus the
 * organizations (GitHub) or groups (GitLab) its token can publish into.
 * `name` is the path segment the create API takes; `displayName` is what the
 * picker shows.
 */
export interface ProviderOwner {
  readonly name: string
  readonly displayName: string
  readonly kind: 'user' | 'organization' | 'group'
}

/** Payload for creating a hosted repository (create / publish flows). */
export interface CreateRepoRequest {
  /** Owner path segment: an account login, an org, or a group path. */
  readonly owner: string
  readonly name: string
  /** '' is a real choice — the dialog's empty description field. */
  readonly description: string
  readonly isPrivate: boolean
}

/**
 * What the fork dialog is allowed to offer: the repository the fork would
 * copy (`origin`, parsed and pre-checked by main) and the signed-in GitHub
 * accounts on that host — the same filter the failed-push offer uses, so a
 * dialog that opens never has an empty account row list.
 */
export interface ForkPreflight {
  readonly parentFullName: string
  readonly parentWebUrl: string
  readonly accounts: ReadonlyArray<AccountInfo>
}

export type RemoteRepoSort = 'pushed' | 'created' | 'name'

export interface RemoteRepoQuery {
  /**
   * Provider-side text filter where supported (GitHub Search API, GitLab
   * `?search=`); always re-filtered client-side as well.
   */
  readonly search?: string
  readonly cursor?: string | null
  readonly perPage?: number
  /** Server-side ordering where the provider supports one. */
  readonly sort?: RemoteRepoSort
}

/** Kick-off data for a browser sign-in; the renderer decides when to open it. */
export type SignInChallenge =
  | {
      /** GitHub's device flow — the only code sign-in GitHub offers (plus PATs). */
      readonly kind: 'github-device'
      readonly requestId: string
      /** The XXXX-XXXX code the user types at verificationUrl. */
      readonly userCode: string
      readonly verificationUrl: string
      /** Unix ms when the device code expires. */
      readonly expiresAt: number
      readonly intervalMs: number
    }
  | {
      readonly kind: 'gitlab-browser'
      readonly requestId: string
      readonly authorizeUrl: string
    }

/**
 * Outcome of re-validating every stored account's token against the
 * provider (run at boot): `accounts` is the refreshed list and `signedOut`
 * names the accounts whose token no longer works and were removed.
 */
export interface AccountSyncReport {
  readonly accounts: AccountInfo[]
  readonly signedOut: ReadonlyArray<{
    readonly login: string
    readonly provider: AccountProvider
  }>
}

/** Result of polling a pending sign-in. */
export type SignInStatus =
  | { readonly status: 'pending' }
  | { readonly status: 'signed-in'; readonly account: AccountInfo }
  | { readonly status: 'failed'; readonly message: string }

export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: string }

/** The media families the diff pane can preview natively. */
export type PreviewKind = 'image' | 'video' | 'audio' | 'model'

/**
 * One file a 3D model references — a .gltf buffer or image, a .mtl, the
 * textures a .mtl maps — read from the same place as the model itself.
 */
export interface PreviewResource {
  /** Repository-relative path, the key the viewer matches loader URLs against. */
  readonly path: string
  readonly byteLength: number
  readonly data: ArrayBuffer
}

/**
 * A media file's bytes for the diff pane's preview: from the working tree,
 * or from a commit's tree when fetched with a sha. `data` is absent when the
 * file exceeds the preview size limit — the pane says so instead of hanging.
 * Models also carry their sidecars, since a bare .gltf/.obj is usually an
 * empty shell; `resourcesTruncated` marks a set stopped by a cap.
 */
export interface FilePreview {
  readonly kind: PreviewKind
  readonly mime: string
  readonly byteLength: number
  readonly data?: ArrayBuffer
  readonly resources?: ReadonlyArray<PreviewResource>
  readonly resourcesTruncated?: boolean
}
