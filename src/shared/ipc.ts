import type {
  AccountInfo,
  AccountProvider,
  AccountSyncReport,
  AddRepositoriesResult,
  AiMergeOutcome,
  BranchList,
  CommitInfo,
  CheckRunInfo,
  CheckoutResult,
  CompareResult,
  IssueDetail,
  IssueComment,
  IssueInfo,
  PullRequestInfo,
  RulesetInfo,
  SecretAlertInfo,
  DiffCheck,
  CreateRepoRequest,
  ExternalApp,
  FilePreview,
  FileStatus,
  ForkPreflight,
  GeneratedCommitMessage,
  GitHubTarget,
  GitConfigInfo,
  GitignoreResult,
  IgnoreRequest,
  IpcResult,
  LogQuery,
  ManagedRepository,
  MergeExchange,
  PublicSettings,
  ProviderOwner,
  RemoteRepoPage,
  RemoteRepoQuery,
  RemoteRepository,
  LargeFile,
  GitAvailability,
  LfsStatus,
  RemoveRepositoriesResult,
  RepoSummaryEntry,
  RepoScanOutcome,
  Repository,
  RepositoryStatus,
  ResetMode,
  SettingsPatch,
  SignInChallenge,
  SignInStatus,
  StashEntry,
  TagInfo,
  TerminalSessionInfo,
  UncommittedChangesStrategy,
  WorkflowKind,
  WorktreeInfo
} from './models'
import type { PackageScripts } from './scripts'
import type { ReflogEntry } from './reflog'
import type { CliShimResult } from './cli-shim'
import type { SubmoduleEntry } from './submodule'
import type { StashApplyResult } from './stash'
import type { CopilotAppOpenResult } from './copilot-app'
import type { UpdateCheckResult } from './updates'

export interface RequestResponseChannels {
  listRepositories: () => ManagedRepository[]
  addRepository: (path: string) => Repository
  selectDirectories: () => ReadonlyArray<string> | null
  addRepositories: (paths: ReadonlyArray<string>) => AddRepositoriesResult
  scanRepositories: () => RepoScanOutcome
  getRepoSummaries: (paths: ReadonlyArray<string>) => RepoSummaryEntry[]
  removeRepositories: (
    ids: ReadonlyArray<string>,
    deleteFromDisk: boolean
  ) => RemoveRepositoriesResult
  getSettings: () => PublicSettings
  saveSettings: (patch: SettingsPatch) => PublicSettings
  selectDirectory: () => string | null
  selectFile: () => string | null
  testAiConnection: (config?: {
    baseUrl: string
    model: string
    apiKey?: string
  }) => { ok: boolean; message: string }
  suggestCloneFolder: (url: string) => string

  checkForUpdates: () => UpdateCheckResult
  downloadUpdate: () => void
  quitAndInstallUpdate: () => void
  getAppVersion: () => string

  listAccounts: () => AccountInfo[]
  signInWithToken: (
    provider: AccountProvider,
    token: string,
    apiBase?: string
  ) => AccountInfo
  beginSignIn: (
    provider: AccountProvider,
    apiBase?: string
  ) => SignInChallenge
  pollSignIn: (requestId: string) => SignInStatus
  cancelSignIn: (requestId: string) => void
  removeAccount: (id: string) => void
  syncAccounts: () => AccountSyncReport
  accountAvatar: (accountId: string) => string | null
  listRemoteRepositories: (
    accountId: string,
    query?: RemoteRepoQuery
  ) => RemoteRepoPage
  listAccountOwners: (accountId: string) => ProviderOwner[]
  createRemoteRepository: (
    accountId: string,
    request: CreateRepoRequest
  ) => RemoteRepository
  publishRepository: (
    repoPath: string,
    accountId: string,
    request: CreateRepoRequest
  ) => RemoteRepository
  forkPreflight: (repoPath: string) => ForkPreflight
  forkRepository: (repoPath: string, accountId: string) => RemoteRepository
  createPullRequest: (repoPath: string) => void
  createLocalRepository: (
    parentDir: string,
    name: string,
    addReadme: boolean
  ) => Repository

  startWatching: (repoPath: string) => void
  stopWatching: () => void

  getStatus: (repoPath: string) => RepositoryStatus
  stagePaths: (repoPath: string, paths: ReadonlyArray<string>) => void
  unstagePaths: (repoPath: string, paths: ReadonlyArray<string>) => void
  discardPaths: (repoPath: string, paths: ReadonlyArray<string>) => void
  resolveConflict: (
    repoPath: string,
    path: string,
    side: 'ours' | 'theirs' | 'resolved'
  ) => void
  addToGitignore: (
    repoPath: string,
    path: string,
    request: IgnoreRequest
  ) => GitignoreResult

  getPathDiff: (
    repoPath: string,
    path: string,
    oldPath?: string
  ) => string
  getCommitFileDiff: (repoPath: string, sha: string, path: string) => string
  getCommitFiles: (repoPath: string, sha: string) => FileStatus[]
  getPreview: (repoPath: string, path: string, sha?: string) => FilePreview | null

  commitPaths: (
    repoPath: string,
    summary: string,
    description: string,
    selectedPaths: ReadonlyArray<string>,
    stagedPaths?: ReadonlyArray<string>
  ) => string
  amendCommit: (
    repoPath: string,
    summary: string,
    description: string,
    paths: ReadonlyArray<string>,
    expectedSha?: string
  ) => string
  undoLastCommit: (repoPath: string, expectedSha: string) => void
  uncommitCommit: (repoPath: string, sha: string) => void
  uncommitAllUnpushed: (repoPath: string, expectedSha: string) => string[]
  revertCommit: (repoPath: string, sha: string) => void
  cherryPickCommit: (repoPath: string, sha: string) => void

  continueOperation: (repoPath: string, kind: WorkflowKind) => void
  abortOperation: (repoPath: string, kind: WorkflowKind) => void

  listStashes: (repoPath: string) => StashEntry[]
  stashAll: (repoPath: string, message?: string) => void
  applyStash: (
    repoPath: string,
    index: number,
    withIndex?: boolean
  ) => StashApplyResult
  popStash: (
    repoPath: string,
    index: number,
    withIndex?: boolean
  ) => StashApplyResult
  dropStash: (repoPath: string, index: number) => void
  stashSetAsideCollisions: (
    repoPath: string,
    paths: ReadonlyArray<string>
  ) => string[]
  stashDiscardCollisions: (repoPath: string, paths: ReadonlyArray<string>) => void
  getStashDiff: (repoPath: string, index: number) => string
  summarizeStash: (repoPath: string, index: number) => GeneratedCommitMessage
  setStashMessage: (
    repoPath: string,
    index: number,
    title: string,
    description: string,
    branch?: string
  ) => void

  getBranches: (repoPath: string) => BranchList
  checkoutBranch: (
    repoPath: string,
    name: string,
    fromRemote?: string,
    force?: boolean
  ) => void
  mergeBranch: (repoPath: string, name: string, fromRemote?: string) => string
  createBranch: (repoPath: string, name: string, startPoint?: string) => void
  deleteBranch: (repoPath: string, name: string, force: boolean) => void
  renameBranch: (repoPath: string, oldName: string, newName: string) => void
  deleteRemoteBranch: (repoPath: string, remote: string, name: string) => void

  getTags: (repoPath: string) => TagInfo[]
  createTag: (repoPath: string, name: string, sha: string) => void
  deleteTag: (repoPath: string, name: string) => void

  forcePush: (repoPath: string) => string
  updateFromDefaultBranch: (repoPath: string) => string
  squashMergeBranch: (
    repoPath: string,
    name: string,
    fromRemote?: string
  ) => string
  rebaseBranch: (repoPath: string, name: string, fromRemote?: string) => string

  checkoutCommit: (
    repoPath: string,
    sha: string,
    strategy: UncommittedChangesStrategy
  ) => string
  resetToCommit: (repoPath: string, sha: string, mode: ResetMode) => void
  cherryPickCommits: (repoPath: string, shas: ReadonlyArray<string>) => string

  reorderCommits: (
    repoPath: string,
    toMoveShas: ReadonlyArray<string>,
    beforeCommitSha: string | null
  ) => string
  squashCommits: (
    repoPath: string,
    toSquashShas: ReadonlyArray<string>,
    squashOntoSha: string,
    commitMessage: string
  ) => string
  compareBranches: (repoPath: string, base: string) => CompareResult
  listPullRequests: (repoPath: string) => PullRequestInfo[]
  checkoutPullRequest: (
    repoPath: string,
    pr: PullRequestInfo
  ) => CheckoutResult
  getCheckRuns: (repoPath: string, ref: string) => CheckRunInfo[]
  listIssues: (repoPath: string) => IssueInfo[]
  getIssueDetail: (repoPath: string, number: number) => IssueDetail
  postIssueComment: (repoPath: string, number: number, body: string) => IssueComment
  listMentionables: (repoPath: string) => string[]
  listSecretAlerts: (repoPath: string) => SecretAlertInfo[]
  getDefaultBranch: (repoPath: string) => string | null
  pushBranch: (repoPath: string, branch: string) => string
  listRulesets: (repoPath: string) => RulesetInfo[]
  getDiffChecks: (repoPath: string, path?: string) => DiffCheck[]

  listWorktrees: (repoPath: string) => WorktreeInfo[]
  createWorktree: (
    repoPath: string,
    path: string,
    branch?: string,
    newBranch?: string,
    startPoint?: string
  ) => string
  deleteWorktree: (repoPath: string, path: string, force?: boolean) => void
  moveWorktree: (repoPath: string, path: string, newPath: string) => void

  getLog: (repoPath: string, query?: LogQuery) => CommitInfo[]

  fetch: (repoPath: string) => string
  push: (repoPath: string) => string
  pull: (repoPath: string) => string
  getRemoteUrl: (repoPath: string) => string | null
  webHostLabel: (repoPath: string) => string | null
  addRemote: (repoPath: string, url: string) => void
  setRemoteUrl: (repoPath: string, url: string) => void
  getConfigInfo: (repoPath: string) => GitConfigInfo
  setConfigInfo: (repoPath: string, name: string, email: string) => void
  cloneRepository: (
    url: string,
    parentDir: string,
    folderName: string
  ) => Repository
  viewOnGitHub: (repoPath: string, target: GitHubTarget) => void

  revealInFolder: (repoPath: string, path: string) => void
  openFile: (repoPath: string, path: string) => void
  openExternal: (url: string) => void
  writeClipboard: (text: string) => void
  listExternalApps: (refresh?: boolean) => ExternalApp[]
  openInExternalApp: (repoPath: string, appId: string) => void

  showNotification: (title: string, body: string) => void
  showLogs: () => void

  setRepositoryAlias: (id: string, alias: string) => Repository | null
  relocateRepository: (id: string, newPath: string) => Repository
  getLargeFiles: (repoPath: string) => LargeFile[]
  setGlobalGitConfig: (key: string, value: string | null) => void

  checkGitAvailable: () => GitAvailability
  approveGitCredential: (
    repoPath: string,
    username: string,
    password: string
  ) => void
  getReflog: (repoPath: string, maxCount?: number) => ReflogEntry[]

  checkLfs: (repoPath: string) => LfsStatus
  initLfs: (repoPath: string) => string
  trustGitCertificate: (repoPath: string) => void
  installCliShim: () => CliShimResult
  uninstallCliShim: () => CliShimResult

  getSubmoduleStatus: (repoPath: string) => SubmoduleEntry[]
  updateSubmodules: (repoPath: string) => string

  listAiModels: () => string[]
  openInCopilotApp: (repoPath: string) => CopilotAppOpenResult
  chatCompletion: (
    messages: ReadonlyArray<{ role: string; content: string }>
  ) => string
  applySelectionPatch: (repoPath: string, patch: string) => string

  /**
   * The repository root's package.json scripts for the Scripts desk
   * (src/main/package-scripts.ts). Missing file or no `scripts` map answers
   * an empty list (the tab stays hidden); a malformed file answers with the
   * reason in `error` so the section can say why it is empty. `manager` is
   * the package manager the Run buttons type their command with, taken from a
   * `packageManager` field or, failing that, the lockfiles present. `install`
   * says whether the dependencies those scripts need look installed and
   * current; the desk tints its Install row accordingly but never blocks a
   * Run press on it.
   */
  getPackageScripts: (repoPath: string) => PackageScripts

  terminalStart: (repoPath: string, cols: number, rows: number) => TerminalSessionInfo
  terminalAttach: (repoPath: string, cols: number, rows: number, slot: number) => TerminalSessionInfo
  terminalWrite: (id: string, data: string) => void
  terminalResize: (id: string, cols: number, rows: number) => void
  terminalKill: (id: string) => void

  getMenuBar: () => MenuBarSpec[]
  triggerMenuAction: (action: MenuAction) => void
  runMenuRole: (role: MenuRole) => void

  generateCommitMessage: (
    repoPath: string,
    paths: ReadonlyArray<string>
  ) => GeneratedCommitMessage
  cancelGenerateCommitMessage: (repoPath: string) => void

  aiResolveConflict: (
    repoPath: string,
    path: string,
    exchanges: ReadonlyArray<MergeExchange>,
    forceResolve?: boolean
  ) => AiMergeOutcome
  cancelAiResolve: (repoPath: string, path: string) => void
}

export type RequestResponseChannel = keyof RequestResponseChannels

export type ChannelResult<K extends RequestResponseChannel> = IpcResult<
  Awaited<ReturnType<RequestResponseChannels[K]>>
>

export type MenuAction =
  | 'commit'
  | 'stage-all'
  | 'unstage-all'
  | 'refresh'
  | 'fetch'
  | 'pull'
  | 'push'
  | 'force-push'
  | 'update-from-default'
  | 'compare-to-branch'
  | 'squash-merge-branch'
  | 'rebase-branch'
  | 'new-branch'
  | 'merge-branch'
  | 'show-preferences'
  | 'add-repository'
  | 'clone-repository'
  | 'new-repository'
  | 'publish-repository'
  | 'create-fork'
  | 'create-pull-request'
  | 'manage-repositories'
  | 'remove-repository'
  | 'stash-all'
  | 'toggle-stashed-changes'
  | 'edit-last-commit'
  | 'undo-commit'
  | 'show-unpushed-commits'
  | 'copy-sha'
  | 'revert-commit'
  | 'cherry-pick-commit'
  | 'cherry-pick-selected'
  | 'reorder-commits'
  | 'squash-commits'
  | 'create-branch-from-commit'
  | 'create-tag'
  | 'delete-tag'
  | 'reset-to-commit'
  | 'checkout-commit'
  | 'delete-branch'
  | 'rename-branch'
  | 'view-on-github'
  | 'view-commit-on-github'
  | 'preview-pull-request'
  | 'view-branch-on-github'
  | 'compare-on-github'
  | 'create-issue'
  | 'pull-requests'
  | 'issues'
  | 'secret-alerts'
  | 'checks-selected'
  | 'preview-pull-request'
  | 'open-pull-request'
  | 'repo-rules'
  | 'repo-settings'
  | 'go-to-commit-message'
  | 'toggle-changes-filter'
  | 'open-external-editor'
  | 'open-with-external-editor'
  | 'find-in-diff'
  | 'report-issue'
  | 'contact-support'
  | 'keyboard-shortcuts'
  | 'show-logs'
  | 'explore-github'
  | 'show-acknowledgements'
  | 'show-reflog'
  | 'install-cli'
  | 'uninstall-cli'
  | 'show-submodules'
  | 'open-copilot-app'
  | 'increase-active-resizable-width'
  | 'decrease-active-resizable-width'
  | 'new-worktree'
  | 'show-worktrees'
  | 'toggle-terminal'
  | 'check-updates'
  | 'show-about'
  | 'donate'

export const MENU_ACTION_CHANNEL = 'menu-action'

export type MenuRole =
  | 'undo'
  | 'redo'
  | 'cut'
  | 'copy'
  | 'paste'
  | 'selectAll'
  | 'reload'
  | 'toggleDevTools'
  | 'resetZoom'
  | 'zoomIn'
  | 'zoomOut'
  | 'togglefullscreen'
  | 'close'
  | 'quit'

export interface MenuEntrySpec {
  readonly label?: string
  readonly accelerator?: string
  readonly action?: MenuAction
  readonly role?: MenuRole
  readonly separator?: boolean
}

export interface MenuBarSpec {
  readonly label: string
  readonly items: ReadonlyArray<MenuEntrySpec>
}

export const REPO_CHANGED_CHANNEL = 'repo-changed'

export const TERMINAL_OUTPUT_CHANNEL = 'terminal-output'

export const TERMINAL_EXIT_CHANNEL = 'terminal-exit'

export const UPDATE_STATE_CHANNEL = 'update-state'

export const REPOS_CHANGED_CHANNEL = 'repos-changed'
