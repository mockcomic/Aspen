import {
  createContext,
  useContext,
  useSyncExternalStore
} from 'react'
import type {
  AccountInfo,
  AccountProvider,
  BranchInfo,
  CommitInfo,
  DiffCheck,
  LargeFile,
  CheckRunInfo,
  CompareResult,
  CreateRepoRequest,
  IssueDetail,
  IssueInfo,
  PullRequestInfo,
  RulesetInfo,
  SecretAlertInfo,
  CoAuthor,
  ExternalApp,
  FilePreview,
  FileStatus,
  ForkPreflight,
  GeneratedCommitMessage,
  GitConfigInfo,
  GitHubTarget,
  GitignoreResult,
  IgnoreRequest,
  LogQuery,
  ManagedRepository,
  MergeAnswer,
  MergeExchange,
  MergeQuestion,
  PublicSettings,
  ProviderOwner,
  RemoteRepoPage,
  RemoteRepoSort,
  RemoteRepository,
  RepoScanOutcome,
  Repository,
  RepositoryStatus,
  ResetMode,
  SettingsPatch,
  SignInChallenge,
  StashEntry,
  TagInfo,
  UncommittedChangesStrategy,
  WorkflowKind,
  WorktreeInfo
} from '../../shared/models'
import type { MenuAction } from '../../shared/ipc'
import { installCommandLine, scriptCommandLine, type PackageScripts } from '../../shared/scripts'
import type { ShellScripts } from '../../shared/shell-scripts'
import { appendTrailers, buildCoAuthorTrailers } from '../../shared/trailers'
import type { ThemeId } from '../../shared/themes'
import { themeBase } from '../../shared/themes'
import {
  CONTACT_SUPPORT_URL,
  DONATE_URL,
  EXPLORE_URL,
  REPORT_ISSUE_URL
} from '../../shared/links'
import {
  GITHUB_FILE_LIMIT_MB,
  formatLargeFiles,
  isHookFailure
} from '../../shared/commit-guards'
import { isAuthFailure, isCertFailure } from '../../shared/git-auth'
import { isLfsMissingError } from '../../shared/git-lfs'
import type { ReflogEntry } from '../../shared/reflog'
import type { SubmoduleEntry } from '../../shared/submodule'
import { RELEASES_URL, type UpdateState } from '../../shared/updates'
import {
  isNeedsForkRejectionMessage,
  isNeedsPullRejectionMessage,
  isNoOriginMessage
} from '../../shared/push-rejection'
import { emptyStrip, type TabStrip, type TerminalTab } from './terminal-tabs'
import type { AttentionNoticeId, AttentionRequest } from './attention'
import {
  authRevokedAttention,
  conflictedPaths,
  conflictSignature,
  conflictsAttention,
  mergeAttentionCause,
  pullAttentionCause,
  pushRejectedAttention,
  updateAvailableAttention,
  workflowKindOf
} from './attention'
import {
  autoFetchDelayMs,
  autoFetchSkipReason
} from '../../shared/auto-fetch'
import { aiLooksUnconfigured, firstRunStep } from './progressive'
import type { AiBatchOutcome, AiBatchState } from './ai-batch'
import { summarizeAiBatch } from './ai-batch'
import { call, onMenuAction, onRepoChanged, onReposChanged, onUpdateState } from './api'
import {
  adjustWidth,
  rangeFor,
  readStoredWidth,
  writeStoredWidth,
  RESIZABLE_STEP,
  QUEUE_KEY,
  TRAY_KEY,
  TERMINAL_KEY as PANE_TERMINAL_KEY,
  QUEUE_RANGE,
  TRAY_RANGE,
  TERMINAL_RANGE,
  type ResizablePane
} from './widths'
import {
  extractSecretScanningResults,
  type SecretScanResult
} from '../../shared/secret-scan'
import {
  checkoutNeedsAsk,
  isLocalChangesRejection
} from '../../shared/checkout'
import type { StashApplyFailure } from '../../shared/stash'
import {
  buildChatSystemPrompt,
  trimChatHistory,
  type ChatMessage,
  type RepoChatContext
} from '../../shared/chat'

export interface ToastAction {
  readonly label: string
  readonly onClick: () => void
}

export interface Toast {
  readonly id: number
  readonly kind: 'info' | 'error' | 'success'
  readonly text: string
  readonly actions?: ReadonlyArray<ToastAction>

  readonly leaving?: boolean
}

export interface ConfirmRequest {
  readonly title: string
  readonly message: string
  readonly confirmLabel: string
  readonly tone?: 'danger'
  readonly altLabel?: string
  readonly onAlt?: () => void
  readonly onConfirm: () => void
}

export interface StashApplyBlockedPlan {
  readonly repoPath: string
  readonly verb: 'apply' | 'pop'
  readonly index: number
  readonly label: string
  readonly failure: StashApplyFailure
}

export type DeskView =
  | 'review'
  | 'history'
  | 'outbox'
  | 'conflicts'
  | 'stash'
  | 'scripts'
  | 'shell'
  | 'chat'
  | 'pulls'
  | 'branches'

export interface TerminalRunRequest {
  readonly command: string
  readonly label: string
  readonly nonce: number
}

export interface RepoTerminalState {
  readonly open: boolean
  readonly strip: TabStrip
}

export interface AiMergeState {
  readonly path: string
  readonly busy: boolean
  readonly questions: ReadonlyArray<MergeQuestion> | null
  readonly exchanges: ReadonlyArray<MergeExchange>
  readonly error: string | null
}

export interface HintFlags {
  readonly firstCommitDone: boolean
  readonly firstPushDone: boolean
  readonly coachingDismissed: boolean
}

const HINT_FLAGS: ReadonlyArray<keyof HintFlags> = [
  'firstCommitDone',
  'firstPushDone',
  'coachingDismissed'
]

function readHintFlags(): HintFlags {
  const flags = {
    firstCommitDone: false,
    firstPushDone: false,
    coachingDismissed: false
  } as Record<keyof HintFlags, boolean>
  for (const key of HINT_FLAGS) {
    try {
      flags[key] = localStorage.getItem(`aspen.hints.${key}`) === '1'
    } catch {
    }
  }
  return flags
}

function writeHintFlag(key: keyof HintFlags, value: boolean): void {
  try {
    localStorage.setItem(`aspen.hints.${key}`, value ? '1' : '0')
  } catch {
  }
}

export interface RepoDraft {
  summary: string
  description: string
  checked: Set<string>
}

export interface AmendState {
  readonly sha: string
  readonly summary: string
  readonly description: string
}

export interface LastCommitState {
  readonly sha: string
  readonly summary: string
  readonly description: string
  readonly paths: ReadonlyArray<string>
  readonly unpushed: boolean
}

export type DeskStatusFilter =
  | 'all'
  | 'new'
  | 'modified'
  | 'deleted'
  | 'other'
  | 'included'

export interface AppState {
  readonly repositories: ReadonlyArray<ManagedRepository>
  readonly selectedRepo: Repository | null
  readonly status: RepositoryStatus | null
  readonly statusError: string | null
  readonly branches: ReadonlyArray<BranchInfo>
  readonly remoteBranches: ReadonlyArray<BranchInfo>
  readonly branchesError: string | null
  readonly commits: ReadonlyArray<CommitInfo>
  readonly commitsLoading: boolean
  readonly logError: string | null
  readonly logSearch: string
  readonly logAuthor: string
  readonly logExhausted: boolean
  readonly view: DeskView
  readonly deskFilter: string
  readonly deskStatusFilter: DeskStatusFilter
  readonly deskFilterBarOpen: boolean
  readonly fileChecks: ReadonlyArray<DiffCheck>
  readonly selectedStashIndex: number | null

  readonly stashDiff: string | null
  readonly stashDiffError: string | null

  readonly stashDiffIndex: number | null
  readonly scopeAdds: number
  readonly scopeDels: number
  readonly scopeLoading: boolean
  readonly selectedFilePath: string | null
  readonly selectedFileDiff: string | null
  readonly selectedFileError: string | null
  readonly selectedFilePreview: FilePreview | null
  readonly selectedFileOldPreview: FilePreview | null
  readonly selectedCommit: CommitInfo | null
  readonly selectedCommits: ReadonlyArray<string>
  readonly squashCommitsOpen: boolean
  readonly squashShas: ReadonlyArray<string>
  readonly reorderCommitsOpen: boolean
  readonly reorderShas: ReadonlyArray<string>
  readonly commitFiles: ReadonlyArray<FileStatus>
  readonly commitFilesLoading: boolean
  readonly commitFilesError: string | null
  readonly selectedCommitFilePath: string | null
  readonly selectedCommitFileDiff: string | null
  readonly selectedCommitFileError: string | null
  readonly selectedCommitFilePreview: FilePreview | null
  readonly drafts: ReadonlyMap<string, RepoDraft>
  readonly amend: AmendState | null
  readonly lastCommit: LastCommitState | null
  readonly stashes: ReadonlyArray<StashEntry>
  readonly identity: GitConfigInfo | null
  readonly remoteUrl: string | null
  readonly webHostLabel: string | null
  readonly externalApps: ReadonlyArray<ExternalApp>
  readonly openWithOpen: boolean
  readonly findSignal: number
  readonly recentSummaries: ReadonlyArray<string>
  readonly shortcutsOpen: boolean
  readonly repoSettingsOpen: boolean
  readonly hookFailed: string | null
  readonly firstRun: 'terms' | null
  readonly ackOpen: boolean
  readonly gitMissing: boolean
  readonly authPrompt: { repoPath: string; message: string } | null
  readonly reflogOpen: boolean
  readonly reflogEntries: ReadonlyArray<ReflogEntry>
  readonly reflogLoading: boolean
  readonly lfsMissing: boolean
  readonly certPrompt: { repoPath: string; message: string } | null
  readonly submodulesOpen: boolean
  readonly submodules: ReadonlyArray<SubmoduleEntry>
  readonly submodulesLoading: boolean
  readonly copilotAppNotFound: boolean
  readonly thankYouOpen: boolean
  readonly queueWidth: number | null
  readonly trayWidth: number | null
  readonly terminalHeight: number | null
  readonly activeResizable: ResizablePane | null
  readonly headChecks: ReadonlyArray<CheckRunInfo> | null
  readonly secretScanPush: ReadonlyArray<SecretScanResult> | null
  readonly chatMessages: ReadonlyArray<ChatMessage>
  readonly chatBusy: boolean
  readonly checkoutStrategy: {
    readonly name: string
    readonly fromRemote?: string
    readonly refused: boolean
    readonly fileCount: number
  } | null
  readonly stashApplyBlocked: StashApplyBlockedPlan | null
  readonly issueDetail: IssueDetail | null
  readonly issueDetailBusy: boolean
  readonly mentionables: ReadonlyArray<string>
  readonly terminals: Readonly<Record<string, RepoTerminalState>>
  readonly packageScripts: PackageScripts | null
  readonly shellScripts: ShellScripts | null
  readonly terminalRun: TerminalRunRequest | null
  readonly busy: string | null
  readonly pushNeedsPull: boolean
  readonly showFork: boolean
  readonly forkPreflight: ForkPreflight | null
  readonly aiBusy: boolean
  readonly aiMerge: AiMergeState | null
  readonly aiBatch: AiBatchState | null
  readonly celebration: CelebrationPulse | null
  readonly settings: PublicSettings | null
  readonly accounts: ReadonlyArray<AccountInfo>
  readonly avatars: Readonly<Record<string, string | null>>
  readonly signIn: SignInChallenge | null
  readonly signInError: string | null
  readonly toasts: ReadonlyArray<Toast>
  readonly showSettings: boolean
  readonly settingsAiNote: boolean
  readonly hints: HintFlags
  readonly showClone: boolean
  readonly repoDialog: 'new' | 'publish' | null
  readonly showRepoManager: boolean
  readonly showStash: boolean
  readonly showNewBranch: boolean
  readonly newBranchBase: string | null
  readonly renameBranchTarget: string | null
  readonly mergeBranchOpen: boolean
  readonly tags: ReadonlyArray<TagInfo>
  readonly createTagSha: string | null
  readonly deleteTagOpen: boolean
  readonly resetToCommitSha: string | null
  readonly checkoutCommitSha: string | null
  readonly squashMergeOpen: boolean
  readonly rebaseOpen: boolean
  readonly worktreesOpen: boolean
  readonly worktrees: ReadonlyArray<WorktreeInfo>
  readonly compareOpen: boolean
  readonly compareBase: string | null
  readonly compareResult: CompareResult | null
  readonly compareLoading: boolean
  readonly pullRequests: ReadonlyArray<PullRequestInfo>
  readonly pullRequestsOpen: boolean
  readonly pullRequestsLoading: boolean
  readonly issues: ReadonlyArray<IssueInfo>
  readonly issuesOpen: boolean
  readonly issuesLoading: boolean
  readonly secretAlerts: ReadonlyArray<SecretAlertInfo>
  readonly secretAlertsOpen: boolean
  readonly secretAlertsLoading: boolean
  readonly checks: ReadonlyArray<CheckRunInfo>
  readonly checksOpen: boolean
  readonly checksLoading: boolean
  readonly checksSha: string | null
  readonly rulesets: ReadonlyArray<RulesetInfo>
  readonly rulesetsOpen: boolean
  readonly rulesetsLoading: boolean
  readonly coAuthors: ReadonlyArray<CoAuthor>
  readonly coAuthorsOpen: boolean
  readonly summaryFocusSignal: number
  readonly showAbout: boolean
  readonly update: UpdateState | null
  readonly confirm: ConfirmRequest | null
  readonly attention: AttentionRequest | null
  readonly initError: string | null
  readonly lastRefreshedAt: number | null
}

export type CelebrationKind = 'commit' | 'push'

export interface CelebrationPulse {
  readonly kind: CelebrationKind
  readonly nonce: number
}

const initialState: AppState = {
  repositories: [],
  selectedRepo: null,
  status: null,
  statusError: null,
  branches: [],
  remoteBranches: [],
  branchesError: null,
  commits: [],
  commitsLoading: false,
  logError: null,
  logSearch: '',
  logAuthor: '',
  logExhausted: false,
  view: 'review',
  deskFilter: '',
  deskStatusFilter: 'all',
  deskFilterBarOpen: true,
  fileChecks: [],
  selectedStashIndex: null,
  stashDiff: null,
  stashDiffError: null,
  stashDiffIndex: null,
  scopeAdds: 0,
  scopeDels: 0,
  scopeLoading: false,
  selectedFilePath: null,
  selectedFileDiff: null,
  selectedFileError: null,
  selectedFilePreview: null,
  selectedFileOldPreview: null,
  selectedCommit: null,
  selectedCommits: [],
  squashCommitsOpen: false,
  squashShas: [],
  reorderCommitsOpen: false,
  reorderShas: [],
  commitFiles: [],
  commitFilesLoading: false,
  commitFilesError: null,
  selectedCommitFilePath: null,
  selectedCommitFileDiff: null,
  selectedCommitFileError: null,
  selectedCommitFilePreview: null,
  drafts: new Map(),
  amend: null,
  lastCommit: null,
  stashes: [],
  identity: null,
  remoteUrl: null,
  webHostLabel: null,
  externalApps: [],
  openWithOpen: false,
  findSignal: 0,
  recentSummaries: [],
  shortcutsOpen: false,
  repoSettingsOpen: false,
  hookFailed: null,
  firstRun: null,
  ackOpen: false,
  gitMissing: false,
  authPrompt: null,
  reflogOpen: false,
  reflogEntries: [],
  reflogLoading: false,
  lfsMissing: false,
  certPrompt: null,
  submodulesOpen: false,
  submodules: [],
  submodulesLoading: false,
  copilotAppNotFound: false,
  thankYouOpen: false,
  queueWidth: readStoredWidth(QUEUE_KEY, QUEUE_RANGE),
  trayWidth: readStoredWidth(TRAY_KEY, TRAY_RANGE),
  terminalHeight: readStoredWidth(PANE_TERMINAL_KEY, TERMINAL_RANGE),
  activeResizable: null,
  headChecks: null,
  secretScanPush: null,
  chatMessages: [],
  chatBusy: false,
  checkoutStrategy: null,
  stashApplyBlocked: null,
  issueDetail: null,
  issueDetailBusy: false,
  mentionables: [],
  terminals: {},
  packageScripts: null,
  shellScripts: null,
  terminalRun: null,
  busy: null,
  pushNeedsPull: false,
  showFork: false,
  forkPreflight: null,
  aiBusy: false,
  aiMerge: null,
  aiBatch: null,
  celebration: null,
  settings: null,
  accounts: [],
  avatars: {},
  signIn: null,
  signInError: null,
  toasts: [],
  showSettings: false,
  settingsAiNote: false,
  showStash: false,
  hints: {
    firstCommitDone: false,
    firstPushDone: false,
    coachingDismissed: false
  },
  showClone: false,
  repoDialog: null,
  showRepoManager: false,
  showNewBranch: false,
  newBranchBase: null,
  renameBranchTarget: null,
  mergeBranchOpen: false,
  tags: [],
  createTagSha: null,
  deleteTagOpen: false,
  resetToCommitSha: null,
  checkoutCommitSha: null,
  squashMergeOpen: false,
  rebaseOpen: false,
  worktreesOpen: false,
  worktrees: [],
  compareOpen: false,
  compareBase: null,
  compareResult: null,
  compareLoading: false,
  pullRequests: [],
  pullRequestsOpen: false,
  pullRequestsLoading: false,
  issues: [],
  issuesOpen: false,
  issuesLoading: false,
  secretAlerts: [],
  secretAlertsOpen: false,
  secretAlertsLoading: false,
  checks: [],
  checksOpen: false,
  checksLoading: false,
  checksSha: null,
  rulesets: [],
  rulesetsOpen: false,
  rulesetsLoading: false,
  coAuthors: [],
  coAuthorsOpen: false,
  summaryFocusSignal: 0,
  showAbout: false,
  update: null,
  confirm: null,
  attention: null,
  initError: null,
  lastRefreshedAt: null
}

const PAGE_SIZE = 300
const DRAFT_KEY_PREFIX = 'aspen.draft.'

let toastId = 0
let celebrationNonce = 0

function draftKey(repoPath: string): string {
  return `${DRAFT_KEY_PREFIX}${repoPath}`
}

interface StoredDraft {
  summary?: string
  description?: string
  checked?: ReadonlyArray<string>
}

function readStoredDraft(repoPath: string): RepoDraft | null {
  try {
    const raw = localStorage.getItem(draftKey(repoPath))
    if (raw === null) return null
    const parsed = JSON.parse(raw) as StoredDraft
    return {
      summary: typeof parsed.summary === 'string' ? parsed.summary : '',
      description: typeof parsed.description === 'string' ? parsed.description : '',
      checked: new Set(
        Array.isArray(parsed.checked) ? parsed.checked.filter(p => typeof p === 'string') : []
      )
    }
  } catch {
    return null
  }
}

const TERMINAL_KEY = 'aspen.terminals'

function readTerminals(): Readonly<Record<string, RepoTerminalState>> {
  try {
    const raw = localStorage.getItem(TERMINAL_KEY)
    if (raw === null) return {}
    const parsed = JSON.parse(raw) as Record<string, Partial<RepoTerminalState>>
    const out: Record<string, RepoTerminalState> = {}
    for (const [id, entry] of Object.entries(parsed)) {
      if (typeof id !== 'string' || entry === null || typeof entry !== 'object') continue
      out[id] = {
        open: entry.open === true,
        strip: sanitizeStrip(entry.strip)
      }
    }
    return out
  } catch {
    return {}
  }
}

function writeTerminals(value: Readonly<Record<string, RepoTerminalState>>): void {
  try {
    localStorage.setItem(TERMINAL_KEY, JSON.stringify(value))
  } catch {
  }
}

function sanitizeStrip(candidate: unknown): TabStrip {
  const strip = candidate as TabStrip | undefined
  if (strip === undefined) return emptyStrip
  const tabs =
    Array.isArray(strip.tabs) && strip.tabs.length >= 0
      ? strip.tabs.filter(t => t !== null && typeof t === 'object' && Number.isFinite(t.id))
      : []
  const activeId = typeof strip.activeId === 'number' ? strip.activeId : null
  const nextId = Number.isFinite(strip.nextId) && (strip.nextId as number) > 0
    ? (strip.nextId as number)
    : tabs.length + 1
  return { tabs: tabs as ReadonlyArray<TerminalTab>, activeId, nextId }
}

function sameCommitSha(a: string, b: string): boolean {
  const left = a.trim().toLowerCase()
  const right = b.trim().toLowerCase()
  if (left.length < 7 || right.length < 7) return false
  return left === right || left.startsWith(right) || right.startsWith(left)
}

export class AppStore {
  private state: AppState = initialState
  private listeners = new Set<() => void>()
  private inited = false
  private draftSaveTimer: ReturnType<typeof setTimeout> | null = null
  private logDebounce: ReturnType<typeof setTimeout> | null = null
  private logRequest = 0
  private chatEpoch = 0
  private autoFetchTimer: ReturnType<typeof setInterval> | null = null
  private autoFetchInFlight: string | null = null
  private refreshing = false
  private pendingRefresh = false
  private refreshInFlight: Promise<void> = Promise.resolve()
  private runNonce = 0
  private attentionCause: string | null = null

  private prunedPrompted = new Set<string>()

  private maybePromptPrunedBranch(
    repoPath: string,
    status: RepositoryStatus
  ): void {
    const branch = status.branch
    if (
      !status.upstreamGone ||
      branch.length === 0 ||
      branch === '(detached)' ||
      this.prunedPrompted.has(`${repoPath}:${branch}`) ||
      this.state.confirm !== null
    ) {
      return
    }
    this.prunedPrompted.add(`${repoPath}:${branch}`)
    this.update({
      confirm: {
        title: 'Remote branch deleted',
        message:
          `The remote branch for "${branch}" was deleted on GitHub — that usually ` +
          'means its pull request merged. Delete the local branch too?',
        confirmLabel: 'Delete local branch',
        tone: 'danger',
        altLabel: 'Keep it',
        onAlt: () => this.update({ confirm: null }),
        onConfirm: async () => {
          this.update({ confirm: null })
          try {
            await call('deleteBranch', repoPath, branch, false)
            await this.refresh()
            await this.refreshBranches()
            this.toast('success', `Deleted ${branch}`)
          } catch (err) {
            this.toast(
              'error',
              err instanceof Error ? err.message : String(err)
            )
          }
        }
      }
    })
  }
  private attentionDismissedSig: string | null = null
  private mediaQuery: MediaQueryList | null = null
  private mediaHandler: ((e: MediaQueryListEvent) => void) | null = null

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getSnapshot = (): AppState => this.state

  private update(patch: Partial<AppState>): void {
    this.state = { ...this.state, ...patch }
    for (const l of this.listeners) l()
  }

  toast(
    kind: Toast['kind'],
    text: string,
    actions?: ReadonlyArray<ToastAction>
  ): void {
    const shown = this.state.toasts.some(
      t =>
        t.kind === kind &&
        t.text === text &&
        t.leaving !== true &&
        (t.actions?.length ?? 0) === (actions?.length ?? 0)
    )
    if (shown) return
    const id = ++toastId
    this.update({ toasts: [...this.state.toasts, { id, kind, text, actions }] })
    const lifetime = actions !== undefined && actions.length > 0 ? 20_000 : kind === 'error' ? 9_000 : 5_000
    setTimeout(() => this.dismissToast(id), lifetime)
  }

  dismissToast(id: number): void {
    const current = this.state.toasts.find(t => t.id === id)
    if (current === undefined || current.leaving === true) return
    this.update({
      toasts: this.state.toasts.map(t => (t.id === id ? { ...t, leaving: true } : t))
    })
    setTimeout(() => {
      this.update({ toasts: this.state.toasts.filter(t => t.id !== id) })
    }, 160) 
  }

  celebrate(kind: CelebrationKind): void {
    const key: keyof HintFlags =
      kind === 'commit' ? 'firstCommitDone' : 'firstPushDone'
    if (!this.state.hints[key]) {
      writeHintFlag(key, true)
      this.update({ hints: { ...this.state.hints, [key]: true } })
    }
    this.update({ celebration: { kind, nonce: ++celebrationNonce } })
  }

  dismissCoaching(): void {
    writeHintFlag('coachingDismissed', true)
    this.update({
      hints: { ...this.state.hints, coachingDismissed: true }
    })
  }

  private draftFor(repoPath: string): RepoDraft {
    const existing = this.state.drafts.get(repoPath)
    if (existing !== undefined) return existing
    const stored = readStoredDraft(repoPath)
    return stored ?? { summary: '', description: '', checked: new Set<string>() }
  }

  private setDraft(repoPath: string, patch: Partial<RepoDraft>): void {
    const drafts = new Map(this.state.drafts)
    const draft = this.draftFor(repoPath)
    const next = { ...draft, ...patch }
    drafts.set(repoPath, next)
    this.update({ drafts })
    this.persistDraft(repoPath, next)
  }

  private persistDraft(repoPath: string, draft: RepoDraft): void {
    if (this.draftSaveTimer !== null) clearTimeout(this.draftSaveTimer)
    this.draftSaveTimer = setTimeout(() => {
      this.draftSaveTimer = null
      try {
        const empty =
          draft.summary.length === 0 &&
          draft.description.length === 0 &&
          draft.checked.size === 0
        if (empty) localStorage.removeItem(draftKey(repoPath))
        else
          localStorage.setItem(
            draftKey(repoPath),
            JSON.stringify({
              summary: draft.summary,
              description: draft.description,
              checked: [...draft.checked]
            })
          )
      } catch {
      }
    }, 500)
  }

  private listenersBound = false

  async init(): Promise<void> {
    if (this.inited) return
    this.inited = true
    try {
      const [settings, repositories, accounts] = await Promise.all([
        call('getSettings'),
        call('listRepositories'),
        call('listAccounts')
      ])
      this.update({
        settings,
        repositories,
        accounts,
        initError: null,
        hints: readHintFlags(),
        terminals: readTerminals()
      })
      this.applyTheme(settings.theme)
      const step = firstRunStep(settings)
      if (step !== null) this.update({ firstRun: step })
      void this.checkGit()
      void this.loadAvatars()
      void this.syncAccounts()

      const lastPath = localStorage.getItem('aspen.lastRepo')
      const usable = repositories.filter(r => !r.missing)
      const selected =
        usable.find(r => r.path === lastPath) ?? usable[0] ?? null
      if (selected !== null) {
        await this.selectRepo(selected)
      }
    } catch (err) {
      this.inited = false
      this.update({
        initError: err instanceof Error ? err.message : String(err)
      })
      this.toast('error', err instanceof Error ? err.message : String(err))
    }

    this.restartAutoFetchTimer()

    if (this.listenersBound) return
    this.listenersBound = true
    onMenuAction(action => {
      void this.handleMenuAction(action)
    })

    onReposChanged(outcome => this.applyRepoScan(outcome))

    onRepoChanged(repoPath => {
      if (
        this.state.selectedRepo !== null &&
        this.state.selectedRepo.path === repoPath &&
        this.state.busy === null &&
        !this.state.aiBusy &&
        this.state.aiMerge === null
      ) {
        void this.refresh({ silent: true })
      }
    })

    onUpdateState(state => {
      this.applyUpdatePush(state)
    })

    window.addEventListener('focus', () => {
      if (this.state.selectedRepo !== null) void this.refresh({ silent: true })
    })

    window.addEventListener('resize', () => {
      this.clampAllPanes()
    })
    this.clampAllPanes()
  }

  private applyTheme(theme: ThemeId): void {
    if (this.mediaQuery !== null && this.mediaHandler !== null) {
      this.mediaQuery.removeEventListener('change', this.mediaHandler)
    }
    this.mediaQuery = null
    this.mediaHandler = null

    try {
      window.localStorage.setItem('aspen.theme', theme)
    } catch {
    }

    if (theme === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)')
      const handler = (e: MediaQueryListEvent): void => {
        document.documentElement.setAttribute(
          'data-theme',
          e.matches ? 'dark' : 'light'
        )
        document.documentElement.setAttribute(
          'data-theme-base',
          e.matches ? 'dark' : 'light'
        )
      }
      document.documentElement.setAttribute(
        'data-theme',
        mq.matches ? 'dark' : 'light'
      )
      document.documentElement.setAttribute(
        'data-theme-base',
        mq.matches ? 'dark' : 'light'
      )
      mq.addEventListener('change', handler)
      this.mediaQuery = mq
      this.mediaHandler = handler
    } else {
      const base = themeBase(theme, false)
      document.documentElement.setAttribute('data-theme', theme)
      document.documentElement.setAttribute('data-theme-base', base)
    }
  }

  private async handleMenuAction(action: MenuAction): Promise<void> {
    if (
      action !== 'refresh' &&
      action !== 'donate' &&
      action !== 'check-updates' &&
      action !== 'toggle-terminal' &&
      this.state.busy !== null
    ) {
      this.toast('info', 'Wait for the current operation to finish.')
      return
    }
    switch (action) {
      case 'commit':
        await this.commit()
        break
      case 'stage-all':
        await this.stageAll()
        break
      case 'unstage-all':
        await this.unstageAll()
        break
      case 'refresh':
        await this.refresh()
        break
      case 'fetch':
        await this.doSync('fetch')
        break
      case 'pull':
        await this.doSync('pull')
        break
      case 'push':
        await this.doSync('push')
        break
      case 'new-branch':
        this.update({ showNewBranch: true, newBranchBase: null })
        break
      case 'merge-branch':
        this.update({ mergeBranchOpen: true })
        break
      case 'show-preferences':
        this.update({ showSettings: true })
        break
      case 'add-repository':
        await this.addLocalRepository()
        break
      case 'clone-repository':
        this.setCloneOpen(true)
        break
      case 'new-repository':
        this.setRepoDialog('new')
        break
      case 'publish-repository':
        this.openPublishDialog()
        break
      case 'create-fork':
        await this.openForkDialog()
        break
      case 'create-pull-request':
        await this.createPullRequest()
        break
      case 'manage-repositories':
        this.setRepoManagerOpen(true)
        break
      case 'show-about':
        this.update({ showAbout: true })
        break
      case 'check-updates':
        await this.checkForUpdatesNow()
        break
      case 'toggle-terminal':
        this.toggleTerminal()
        break
      case 'donate':
        void call('openExternal', DONATE_URL)
        break
      case 'stash-all':
        this.stashAllChanges()
        break
      case 'edit-last-commit':
        await this.editLastCommit()
        break
      case 'undo-commit':
        this.undoCommit()
        break
      case 'show-unpushed-commits':
        this.showUnpushedCommits()
        break
      case 'copy-sha':
        this.copySelectedCommitSha()
        break
      case 'revert-commit':
        this.revertSelectedCommit()
        break
      case 'cherry-pick-commit':
        this.cherryPickSelectedCommit()
        break
      case 'create-branch-from-commit':
        this.createBranchFromSelectedCommit()
        break
      case 'delete-branch':
        this.deleteCurrentBranch()
        break
      case 'rename-branch':
        this.update({ renameBranchTarget: this.state.status?.branch ?? null })
        break
      case 'view-on-github':
        await this.viewOnGitHub({ kind: 'repo' })
        break
      case 'view-commit-on-github': {
        const sha = this.state.selectedCommit?.sha
        if (sha === undefined || sha.length === 0) {
          this.toast('error', 'Select a commit to open on GitHub.')
          break
        }
        await this.viewOnGitHub({ kind: 'commit', sha })
        break
      }
      case 'preview-pull-request':
        await this.previewPullRequest()
        break
      case 'force-push':
        this.forcePush()
        break
      case 'update-from-default':
        await this.updateFromDefaultBranch()
        break
      case 'squash-merge-branch':
        this.update({ squashMergeOpen: true })
        break
      case 'rebase-branch':
        this.update({ rebaseOpen: true })
        break
      case 'create-tag':
        this.openCreateTag()
        break
      case 'delete-tag':
        this.openDeleteTag()
        break
      case 'reset-to-commit':
        this.openResetToCommit()
        break
      case 'checkout-commit':
        this.openCheckoutCommit()
        break
      case 'cherry-pick-selected':
        this.cherryPickSelectedCommits()
        break
      case 'reorder-commits':
        this.openReorderCommits()
        break
      case 'squash-commits':
        this.openSquashCommits()
        break
      case 'toggle-stashed-changes':
        this.setView(this.state.view === 'stash' ? 'review' : 'stash')
        break
      case 'remove-repository':
        this.removeCurrentRepository()
        break
      case 'new-worktree':
      case 'show-worktrees':
        await this.openWorktrees()
        break
      case 'create-issue':
        await this.viewOnGitHub({ kind: 'issue' })
        break
      case 'view-branch-on-github': {
        const branch = this.state.status?.branch
        if (branch === undefined || branch.length === 0 || branch === '(detached)') {
          this.toast('error', 'There is no branch checked out to open.')
          break
        }
        await this.viewOnGitHub({ kind: 'branch', branch })
        break
      }
      case 'compare-on-github':
        await this.compareOnGitHub()
        break
      case 'compare-to-branch':
        this.openCompare()
        break
      case 'pull-requests':
        await this.openPullRequests()
        break
      case 'issues':
        await this.openIssues()
        break
      case 'secret-alerts':
        await this.openSecretAlerts()
        break
      case 'checks-selected': {
        const sha = this.state.selectedCommit?.sha ?? null
        if (sha === null) {
          this.toast('error', 'Select a commit in History first.')
          break
        }
        await this.loadChecks(sha)
        break
      }
      case 'preview-pull-request':
        await this.previewPullRequest()
        break
      case 'open-pull-request':
        await this.viewOrCreatePullRequest()
        break
      case 'repo-rules':
        await this.openRepoRules()
        break
      case 'go-to-commit-message':
        this.focusCommitMessage()
        break
      case 'toggle-changes-filter':
        this.toggleDeskFilterBar()
        break
      case 'open-external-editor':
        await this.openInDefaultEditor()
        break
      case 'open-with-external-editor':
        await this.openWithPicker()
        break
      case 'find-in-diff':
        this.update({ findSignal: this.state.findSignal + 1 })
        break
      case 'report-issue':
        void call('openExternal', REPORT_ISSUE_URL)
        break
      case 'contact-support':
        void call('openExternal', CONTACT_SUPPORT_URL)
        break
      case 'keyboard-shortcuts':
        this.update({ shortcutsOpen: true })
        break
      case 'repo-settings':
        this.update({ repoSettingsOpen: true })
        break
      case 'show-logs':
        await call('showLogs')
        break
      case 'explore-github':
        void call('openExternal', EXPLORE_URL)
        break
      case 'show-acknowledgements':
        this.update({ ackOpen: true })
        break
      case 'show-reflog':
        await this.openReflog()
        break
      case 'install-cli':
        await this.installCli()
        break
      case 'uninstall-cli':
        await this.uninstallCli()
        break
      case 'show-submodules':
        await this.openSubmodules()
        break
      case 'open-copilot-app':
        await this.openCopilotApp()
        break
      case 'increase-active-resizable-width':
        this.adjustActiveResizable(RESIZABLE_STEP)
        break
      case 'decrease-active-resizable-width':
        this.adjustActiveResizable(-RESIZABLE_STEP)
        break
    }
  }

  async selectRepo(repo: Repository): Promise<void> {
    this.chatEpoch += 1
    localStorage.setItem('aspen.lastRepo', repo.path)
    const drafts = new Map(this.state.drafts)
    drafts.set(repo.path, this.draftFor(repo.path))
    this.attentionCause = null
    this.attentionDismissedSig = null
    this.supersedeAiWork()
    this.update({
      drafts,
      selectedRepo: repo,
      status: null,
      statusError: null,
      pushNeedsPull: false,
      showFork: false,
      forkPreflight: null,
      selectedFilePath: null,
      selectedFileDiff: null,
      selectedFileError: null,
      selectedFilePreview: null,
      selectedFileOldPreview: null,
      selectedCommit: null,
      selectedCommits: [],
      squashCommitsOpen: false,
      squashShas: [],
      reorderCommitsOpen: false,
      reorderShas: [],
      commitFiles: [],
      commitFilesError: null,
      selectedCommitFilePath: null,
      selectedCommitFileDiff: null,
      selectedCommitFilePreview: null,
      amend: null,
      lastCommit: null,
      stashes: [],
      aiMerge: null,
      aiBatch: null,
      attention: null,
      packageScripts: null,
      shellScripts: null,
      chatMessages: [],
      chatBusy: false,
      terminalRun: null,
      view: 'review',
      deskFilter: '',
      deskStatusFilter: 'all',
      deskFilterBarOpen: true,
      fileChecks: [],
      openWithOpen: false,
      findSignal: 0,
      recentSummaries: [],
      shortcutsOpen: false,
      repoSettingsOpen: false,
      hookFailed: null,
      mergeBranchOpen: false,
      showStash: false,
      selectedStashIndex: null,
      stashDiff: null,
      stashDiffError: null,
      stashDiffIndex: null,
      stashApplyBlocked: null,
  scopeAdds: 0,
  scopeDels: 0,
  scopeLoading: false,
      logSearch: '',
      logAuthor: '',
      commits: [],
      tags: [],
      createTagSha: null,
      deleteTagOpen: false,
      resetToCommitSha: null,
      checkoutCommitSha: null,
      squashMergeOpen: false,
      rebaseOpen: false,
      worktreesOpen: false,
      worktrees: [],
      compareOpen: false,
      compareBase: null,
      compareResult: null,
      compareLoading: false,
      pullRequests: [],
      pullRequestsOpen: false,
      pullRequestsLoading: false,
      issues: [],
      issuesOpen: false,
      issuesLoading: false,
      issueDetail: null,
      issueDetailBusy: false,
      mentionables: [],
      secretAlerts: [],
      secretAlertsOpen: false,
      secretAlertsLoading: false,
      checks: [],
      checksOpen: false,
      checksLoading: false,
      checksSha: null,
      rulesets: [],
      rulesetsOpen: false,
      rulesetsLoading: false,
      coAuthors: [],
      coAuthorsOpen: false,
      summaryFocusSignal: 0,
      lfsMissing: false,
      certPrompt: null,
      submodulesOpen: false,
      submodules: [],
      submodulesLoading: false,
      webHostLabel: null
    })
    void call('startWatching', repo.path).catch(() => undefined)
    await Promise.all([
      this.refresh(),
      this.refreshBranches(),
      this.refreshIdentity(),
      this.refreshStashes(),
      this.refreshPackageScripts(),
      this.refreshShellScripts()
    ])
    try {
      const [remoteUrl, webHostLabel] = await Promise.all([
        call('getRemoteUrl', repo.path),
        call('webHostLabel', repo.path)
      ])
      this.update({ remoteUrl, webHostLabel })
    } catch {
      this.update({ remoteUrl: null, webHostLabel: null })
    }
    void this.autoFetch()
    this.restartAutoFetchTimer()
    void this.checkLfs(repo.path)
  }

  async addLocalRepository(): Promise<void> {
    const dir = await call('selectDirectory')
    if (dir === null) return
    try {
      const repo = await call('addRepository', dir)
      const repositories = await call('listRepositories')
      this.update({ repositories })
      await this.selectRepo(repo)
      this.toast('success', `Added ${repo.name}`)
      this.maybeShowThankYou()
    } catch (err) {
      this.toast(
        'error',
        `${err instanceof Error ? err.message : String(err)}\n(Is the folder a git repository?)`
      )
    }
  }

  async addRepositoriesBulk(): Promise<void> {
    const dirs = await call('selectDirectories')
    if (dirs === null) return
    try {
      const result = await call('addRepositories', dirs)
      this.update({ repositories: await call('listRepositories') })
      const parts: string[] = []
      if (result.added.length > 0) parts.push(`Added ${result.added.length}`)
      if (result.skipped.length > 0)
        parts.push(`${result.skipped.length} already in the list`)
      this.toast(
        result.added.length > 0 || result.skipped.length > 0
          ? 'success'
          : 'error',
        parts.length > 0 ? `${parts.join(' · ')}.` : 'Nothing was added.'
      )
      for (const f of result.failed) {
        const name = f.path.split(/[\\/]/).filter(p => p.length > 0).pop() ?? f.path
        this.toast('error', `Could not add "${name}" — ${f.error}`)
      }
      this.maybeShowThankYou()
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  removeRepositories(ids: ReadonlyArray<string>, deleteFromDisk: boolean): void {
    const targets = this.state.repositories.filter(r => ids.includes(r.id))
    if (targets.length === 0) return
    const list = targets
      .slice(0, 5)
      .map(r => r.name)
      .join(', ')
    const more =
      targets.length > 5 ? `, and ${targets.length - 5} more` : ''
    const single = targets.length === 1 ? targets[0].name : null

    const onConfirm = (): void => {
      this.update({ confirm: null })
      void this.runRemoveRepositories(ids, deleteFromDisk)
    }

    if (
      deleteFromDisk &&
      this.state.settings?.confirmRemoveFromDisk === false
    ) {
      void this.runRemoveRepositories(ids, deleteFromDisk)
      return
    }

    this.update({
      confirm: deleteFromDisk
        ? {
            title: 'Move folders to the Recycle Bin?',
            message:
              `${targets.length === 1 ? `The folder for "${single}"` : `${targets.length} repository folders`} ` +
              'will be moved to the Recycle Bin — entire folders, including working files, ' +
              'uncommitted changes and git history. You can restore them from the Bin.\n\n' +
              `${list}${more}`,
            confirmLabel: 'Move to Recycle Bin',
            onConfirm
          }
        : {
            title:
              targets.length === 1 ? 'Remove repository' : 'Remove repositories',
            message: single !== null
              ? `"${single}" will be removed from Aspen. The folder and its git data stay on disk.`
              : `These repositories (${list}${more}) will be removed from Aspen. The folders and their git data stay on disk.`,
            confirmLabel: 'Remove',
            onConfirm
          }
    })
  }

  private async runRemoveRepositories(
    ids: ReadonlyArray<string>,
    deleteFromDisk: boolean
  ): Promise<void> {
    try {
      const result = await call('removeRepositories', ids, deleteFromDisk)
      const repositories = await call('listRepositories')
      const patch: Partial<AppState> = { repositories }
      const selected = this.state.selectedRepo
      if (selected !== null && ids.includes(selected.id)) {
        Object.assign(patch, {
          selectedRepo: null,
          status: null,
          statusError: null,
          commits: [],
          branches: [],
          remoteBranches: [],
          stashApplyBlocked: null
        })
        localStorage.removeItem('aspen.lastRepo')
      }
      this.update(patch)
      const head = deleteFromDisk
        ? `Moved ${result.removed} to the Recycle Bin`
        : `Removed ${result.removed}`
      if (result.trashFailed.length > 0) {
        const detail = result.trashFailed
          .map(
            f =>
              `${f.path.split(/[\\/]/).filter(p => p.length > 0).pop() ?? f.path} (${f.error})`
          )
          .join('; ')
        this.toast('error', `${head} — could not move to the Bin: ${detail}`)
      } else {
        this.toast('success', `${head}.`)
      }
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  removeRepository(): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.removeRepositories([repo.id], false)
  }

  private quietRepoPushes = 0

  private applyRepoScan(outcome: RepoScanOutcome): void {
    const quiet = this.quietRepoPushes > 0
    void (async (): Promise<void> => {
      try {
        const repositories = await call('listRepositories')
        const patch: Partial<AppState> = { repositories }
        const selected = this.state.selectedRepo
        if (selected !== null) {
          const still = repositories.find(r => r.id === selected.id)
          if (still !== undefined && still.path !== selected.path) {

            Object.assign(patch, { selectedRepo: still })
          }
        }
        if (
          selected !== null &&
          outcome.removed.some(r => r.id === selected.id)
        ) {
          this.supersedeAiWork()
          Object.assign(patch, {
            selectedRepo: null,
            status: null,
            statusError: null,
            aiMerge: null,
            aiBatch: null,
            attention: null,
            commits: [],
            branches: [],
            remoteBranches: [],
            stashApplyBlocked: null
          })
          localStorage.removeItem('aspen.lastRepo')
        }
        this.update(patch)
        this.maybeShowThankYou()
        if (quiet) return
        const names = (
          repos: ReadonlyArray<Repository>
        ): string =>
          repos
            .slice(0, 3)
            .map(r => r.name)
            .join(', ') +
          (repos.length > 3 ? ` and ${repos.length - 3} more` : '')
        const parts: string[] = []
        if (outcome.added.length > 0)
          parts.push(`added ${names(outcome.added)}`)
        if (outcome.removed.length > 0)
          parts.push(`removed ${names(outcome.removed)}`)
        if (parts.length > 0)
          this.toast('info', `Watch folder — ${parts.join(' and ')}.`)
      } catch {
      }
    })()
  }

  async chooseScanFolder(): Promise<void> {
    const dir = await call('selectDirectory')
    if (dir === null) return
    this.quietRepoPushes++
    try {
      const settings = await call('saveSettings', { scanFolder: dir })
      const outcome = await call('scanRepositories')
      this.update({
        settings,
        repositories: await call('listRepositories')
      })
      const leaf = dir.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? dir
      this.toast(
        'success',
        outcome.added.length > 0
          ? `Now watching "${leaf}" — added ${outcome.added.length} repository${outcome.added.length === 1 ? '' : 's'}.`
          : `Now watching "${leaf}" for added and removed repositories.`
      )
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    } finally {
      this.quietRepoPushes--
    }
  }

  async clearScanFolder(): Promise<void> {
    try {
      const settings = await call('saveSettings', { scanFolder: '' })
      this.update({ settings })
      this.toast('info', 'Stopped watching the repository folder.')
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async rescanWatchFolder(): Promise<void> {
    this.quietRepoPushes++
    try {
      const outcome = await call('scanRepositories')
      this.update({ repositories: await call('listRepositories') })
      if (outcome.added.length === 0 && outcome.removed.length === 0) {
        this.toast('info', 'No changes — the list matches the folder.')
      }
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    } finally {
      this.quietRepoPushes--
    }
  }

  async fetchRepos(
    paths: ReadonlyArray<string>
  ): Promise<{ ok: number; failures: string[] }> {
    let ok = 0
    const failures: string[] = []
    for (const p of paths) {
      const name = p.split(/[\\/]/).filter(x => x.length > 0).pop() ?? p
      try {
        await call('fetch', p)
        ok++
      } catch (err) {
        failures.push(`${name}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    if (failures.length === 0) {
      this.toast('success', `Fetched ${ok} of ${paths.length}.`)
    } else {
      this.toast(
        'error',
        `Fetched ${ok} of ${paths.length} — ${failures.join('; ').slice(0, 300)}`
      )
    }
    return { ok, failures }
  }

  async copyPaths(paths: ReadonlyArray<string>): Promise<void> {
    try {
      await call('writeClipboard', paths.join('\n'))
      this.toast(
        'info',
        `Copied ${paths.length} folder path${paths.length === 1 ? '' : 's'} to clipboard.`
      )
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async clone(url: string, baseDir: string, folderName: string): Promise<void> {
    if (this.refuseIfBusy()) return
    this.update({ busy: 'clone' })
    let repo: Repository
    try {
      repo = await call('cloneRepository', url, baseDir, folderName)
    } catch (err) {
      this.update({ busy: null })
      this.toast('error', err instanceof Error ? err.message : String(err))
      return
    }
    try {
      window.localStorage.setItem('aspen.lastCloneDir', baseDir)
    } catch {
    }
    try {
      const repositories = await call('listRepositories')
      this.update({ repositories, showClone: false })
      await this.selectRepo(repo)
      this.toast('success', `Cloned ${repo.name} into ${repo.path}.`)
      this.maybeShowThankYou()
      if (this.state.settings?.notificationsEnabled === true) {
        void call(
          'showNotification',
          'Aspen',
          `Cloned ${repo.name} into ${repo.path}.`
        )
      }
    } catch (err) {
      this.toast(
        'error',
        `Cloned ${repo.name}, but Aspen could not open it: ${err instanceof Error ? err.message : String(err)}`
      )
    } finally {
      this.update({ busy: null })
    }
  }

  setRepoDialog(mode: 'new' | 'publish' | null): void {
    this.update({ repoDialog: mode })
    if (mode !== null) void this.refreshAccounts()
  }

  openPublishDialog(): void {
    if (this.state.selectedRepo === null) return
    if (this.state.remoteUrl !== null) {
      this.toast(
        'info',
        'This repository already has an origin — Push publishes the current branch.'
      )
      return
    }
    this.setRepoDialog('publish')
  }

  loadOwners(accountId: string): Promise<ProviderOwner[]> {
    return call('listAccountOwners', accountId)
  }

  async createRepository(o: {
    parentDir: string
    name: string
    description: string
    isPrivate: boolean
    addReadme: boolean
    publish: boolean
    accountId: string | null
    owner: string
  }): Promise<void> {
    if (o.publish && o.accountId === null) {
      this.toast('error', 'Choose an account to publish to — or sign in first.')
      return
    }
    if (this.refuseIfBusy()) return
    this.update({ busy: 'create' })
    let repo: Repository
    try {
      repo = await call('createLocalRepository', o.parentDir, o.name.trim(), o.addReadme)
    } catch (err) {
      this.update({ busy: null })
      this.toast('error', err instanceof Error ? err.message : String(err))
      return
    }
    this.update({ repositories: await call('listRepositories') })
    if (!o.publish) {
      this.update({ busy: null, repoDialog: null })
      await this.selectRepo(repo)
      this.toast(
        'success',
        `Created ${repo.name}. Commit something, then Publish takes it online.`
      )
      return
    }
    try {
      const created = await call(
        'publishRepository',
        repo.path,
        o.accountId as string,
        {
          owner: o.owner,
          name: o.name.trim(),
          description: o.description,
          isPrivate: o.isPrivate
        }
      )
      this.update({ busy: null, repoDialog: null })
      await this.selectRepo(repo)
      this.publishSuccessToast(created, o.accountId as string)
    } catch (err) {
      this.update({ busy: null })
      await this.selectRepo(repo)
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async publishRepository(o: {
    accountId: string
    owner: string
    name: string
    description: string
    isPrivate: boolean
  }): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null || this.refuseIfBusy()) return
    this.update({ busy: 'publish' })
    try {
      const created = await call('publishRepository', repo.path, o.accountId, {
        owner: o.owner,
        name: o.name.trim(),
        description: o.description,
        isPrivate: o.isPrivate
      } satisfies CreateRepoRequest)
      this.update({ busy: null, repoDialog: null, remoteUrl: created.cloneUrl })
      this.publishSuccessToast(created, o.accountId)
      void Promise.all([this.refresh(), this.refreshBranches()])
    } catch (err) {
      this.update({ busy: null })
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  private publishSuccessToast(created: RemoteRepository, accountId: string): void {
    const provider = this.state.accounts.find(a => a.id === accountId)?.provider
    const site =
      provider === 'gitlab'
        ? 'GitLab'
        : provider === 'gitea'
          ? 'Gitea'
          : provider === 'bitbucket'
            ? 'Bitbucket'
            : 'GitHub'
    this.celebrate('push')
    this.toast('success', `Published to ${created.fullName}.`, [
      {
        label: `View on ${site}`,
        onClick: () => void call('openExternal', created.webUrl)
      }
    ])
  }

  private signInTimer: ReturnType<typeof setTimeout> | null = null

  async refreshAccounts(): Promise<void> {
    try {
      this.update({ accounts: await call('listAccounts') })
      void this.loadAvatars()
    } catch {
    }
  }

  async syncAccounts(): Promise<void> {
    try {
      const report = await call('syncAccounts')
      this.update({ accounts: report.accounts })
      if (report.signedOut.length > 0) {
        this.raiseAttention(
          authRevokedAttention(
            report.signedOut,
            () => this.setSettingsOpen(true)
          )
        )
        void this.loadAvatars()
      }
    } catch {
    }
  }

  private async loadAvatars(): Promise<void> {
    for (const account of this.state.accounts) {
      if (account.avatarUrl === null) continue
      if (account.id in this.state.avatars) continue
      void call('accountAvatar', account.id)
        .then(url => {
          this.update({ avatars: { ...this.state.avatars, [account.id]: url } })
        })
        .catch(() => {
          this.update({ avatars: { ...this.state.avatars, [account.id]: null } })
        })
    }
  }

  async signInWithToken(
    provider: AccountProvider,
    token: string,
    apiBase?: string
  ): Promise<{ ok: boolean; message: string; account: AccountInfo | null }> {
    try {
      const account = await call(
        'signInWithToken',
        provider,
        token,
        apiBase !== undefined && apiBase.trim().length > 0 ? apiBase.trim() : undefined
      )
      await this.refreshAccounts()
      this.update({ signIn: null, signInError: null })
      return { ok: true, message: `Signed in as ${account.login}.`, account }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      this.update({ signInError: message })
      return { ok: false, message, account: null }
    }
  }

  async startBrowserSignIn(
    provider: AccountProvider,
    apiBase?: string
  ): Promise<{ ok: boolean; message: string }> {
    try {
      const challenge = await call(
        'beginSignIn',
        provider,
        apiBase !== undefined && apiBase.trim().length > 0 ? apiBase.trim() : undefined
      )
      this.update({ signIn: challenge, signInError: null })
      const openUrl =
        challenge.kind === 'github-device'
          ? challenge.verificationUrl
          : challenge.authorizeUrl
      try {
        await call('openExternal', openUrl)
      } catch {
      }
      this.scheduleSignInPoll(challenge)
      return { ok: true, message: '' }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      this.update({ signIn: null, signInError: message })
      return { ok: false, message }
    }
  }

  private scheduleSignInPoll(challenge: SignInChallenge): void {
    this.stopSignInPoll()
    const every =
      challenge.kind === 'github-device'
        ? Math.max(1_000, challenge.intervalMs)
        : 1_000
    const tick = async (): Promise<void> => {
      try {
        const status = await call('pollSignIn', challenge.requestId)
        if (status.status === 'pending') {
          this.signInTimer = setTimeout(() => void tick(), every)
          return
        }
        this.stopSignInPoll()
        if (status.status === 'signed-in') {
          this.update({ signIn: null, signInError: null })
          await this.refreshAccounts()
          this.toast('success', `Signed in to ${status.account.login}.`)
        } else {
          this.update({ signIn: null, signInError: status.message })
        }
      } catch (err) {
        this.stopSignInPoll()
        this.update({
          signIn: null,
          signInError: err instanceof Error ? err.message : String(err)
        })
      }
    }
    this.signInTimer = setTimeout(() => void tick(), every)
  }

  private stopSignInPoll(): void {
    if (this.signInTimer !== null) clearTimeout(this.signInTimer)
    this.signInTimer = null
  }

  cancelBrowserSignIn(): void {
    const challenge = this.state.signIn
    this.stopSignInPoll()
    this.update({ signIn: null, signInError: null })
    if (challenge !== null) void call('cancelSignIn', challenge.requestId).catch(() => undefined)
  }

  async signOut(accountId: string): Promise<void> {
    try {
      await call('removeAccount', accountId)
      const avatars = { ...this.state.avatars }
      delete avatars[accountId]
      this.update({ avatars })
      await this.refreshAccounts()
      this.toast('info', 'Signed out — the stored token was deleted.')
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async listRemoteRepos(
    accountId: string,
    search: string,
    cursor: string | null,
    sort?: RemoteRepoSort
  ): Promise<RemoteRepoPage> {
    return call('listRemoteRepositories', accountId, { search, cursor, perPage: 50, sort })
  }

  async refresh(options?: { silent?: boolean }): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return

    if (this.refreshing) {
      this.pendingRefresh = true
      return this.refreshInFlight
    }
    this.refreshing = true
    this.refreshInFlight = this.refreshPasses(repo, options)
    return this.refreshInFlight
  }

  private async refreshPasses(
    repo: NonNullable<AppState['selectedRepo']>,
    options?: { silent?: boolean }
  ): Promise<void> {
    try {
      do {
        this.pendingRefresh = false
        try {
          const prevConflicts = this.state.status?.conflictCount ?? 0
          const status = await call('getStatus', repo.path)
          if (this.state.selectedRepo?.path !== repo.path) return
          const draft = this.draftFor(repo.path)
          const valid = new Set(status.files.map(f => f.path))
          const validCheck = this.state.amend !== null ? draft.checked : valid
          const checked = new Set([...draft.checked].filter(p => validCheck.has(p)))
          this.update({
            status,
            statusError: null,
            lastRefreshedAt: Date.now(),
            initError: null
          })
          this.maybePromptPrunedBranch(repo.path, status)
          void this.refreshPackageScripts()
          void this.refreshShellScripts()
          void this.refreshHeadChecks()
          if (status.conflictCount > 0 && prevConflicts === 0) {
            if (this.state.view === 'review') {
              this.update({ view: 'conflicts' })
            }
            this.maybeRaiseConflicts(status, false)
          }
          if (status.conflictCount === 0) {
            this.attentionDismissedSig = null
            if (
              this.state.attention?.kind === 'conflicts' &&
              workflowKindOf(status.inProgress) === null
            ) {
              this.update({ attention: null })
            }
          }
          if (checked.size !== draft.checked.size) {
            this.setDraft(repo.path, { checked })
          }
          if (this.state.selectedFilePath !== null && !valid.has(this.state.selectedFilePath)) {
            this.update({
              selectedFilePath: null,
              selectedFileDiff: null,
              selectedFileError: null,
              selectedFilePreview: null,
              selectedFileOldPreview: null
            })
          }
          if (this.state.view === 'history' || this.state.view === 'outbox') await this.loadLog(false)
        } catch (err) {
          this.update({
            status: options?.silent === true ? this.state.status : null,
            statusError: options?.silent === true ? this.state.statusError : err instanceof Error ? err.message : String(err)
          })
        }
      } while (this.pendingRefresh && this.state.selectedRepo === repo)
    } finally {
      this.refreshing = false
    }
  }

  async refreshBranches(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    try {
      const list = await call('getBranches', repo.path)
      if (this.state.selectedRepo?.path !== repo.path) return
      this.update({
        branches: list.local,
        remoteBranches: list.remote,
        branchesError: null
      })
    } catch (err) {
      this.update({
        branches: [],
        remoteBranches: [],
        branchesError: err instanceof Error ? err.message : String(err)
      })
    }
  }

  async refreshStashes(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    try {
      const stashes = await call('listStashes', repo.path)
      if (this.state.selectedRepo?.path !== repo.path) return
      const sel = this.state.selectedStashIndex
      const next =
        sel !== null && stashes.some(s => s.index === sel)
          ? sel
          : stashes[0]?.index ?? null
      this.update({
        stashes,
        selectedStashIndex: next,

        ...(next !== sel
          ? { stashDiff: null, stashDiffError: null, stashDiffIndex: null }
          : {})
      })
    } catch {
      this.update({
        stashes: [],
        selectedStashIndex: null,
        stashDiff: null,
        stashDiffError: null,
        stashDiffIndex: null
      })
    }
  }

  async refreshIdentity(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    try {
      const identity = await call('getConfigInfo', repo.path)
      if (this.state.selectedRepo?.path !== repo.path) return
      this.update({ identity })
    } catch {
      this.update({ identity: null })
    }
  }

  async refreshPackageScripts(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    try {
      const packageScripts = await call('getPackageScripts', repo.path)
      if (this.state.selectedRepo?.path !== repo.path) return
      this.update({ packageScripts })
    } catch {
      this.update({ packageScripts: null })
    }
  }

  async refreshShellScripts(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    try {
      const shellScripts = await call('getShellScripts', repo.path)
      if (this.state.selectedRepo?.path !== repo.path) return
      this.update({ shellScripts })
    } catch {
      this.update({ shellScripts: null })
    }
  }

  private handToTerminal(line: string, label: string = line): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    if (!this.terminalOf(repo.id).open) this.toggleTerminal()
    this.runNonce += 1
    this.update({ terminalRun: { command: line, label, nonce: this.runNonce } })
  }

  runScript(name: string): void {
    const info = this.state.packageScripts
    if (info === null) return
    const command = scriptCommandLine(info, name)
    if (command === null) return
    this.handToTerminal(command)
  }

  runShellScript(path: string): void {
    const info = this.state.shellScripts
    if (info === null) return
    const entry = info.scripts.find(script => script.path === path)
    if (entry === undefined || entry.command === null) return
    this.handToTerminal(entry.command, entry.path)
  }

  installDependencies(): void {
    const info = this.state.packageScripts
    if (info === null) return
    this.handToTerminal(installCommandLine(info.manager))
  }

  clearTerminalRun(): void {
    if (this.state.terminalRun !== null) this.update({ terminalRun: null })
  }

  private async loadLog(append: boolean): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const request = ++this.logRequest
    const skip = append ? this.state.commits.length : 0
    const view = this.state.view
    const search = this.state.logSearch
    const author = this.state.logAuthor
    this.update({ commitsLoading: true, logError: null })
    try {
      const query: LogQuery = {
        maxCount: PAGE_SIZE,
        skip,
        search,
        author,
        unpushed: view === 'outbox' ? 'only' : 'mark'
      }
      const page = await call('getLog', repo.path, query)
      if (request !== this.logRequest) return
      if (this.state.selectedRepo?.path !== repo.path || this.state.view !== view) return
      const base = append ? this.state.commits.slice(0, skip) : []
      this.update({
        commits: [...base, ...page],
        logExhausted: page.length < PAGE_SIZE,
        commitsLoading: false
      })
    } catch (err) {
      this.update({
        commitsLoading: false,
        commits: append ? this.state.commits : [],
        logError: err instanceof Error ? err.message : String(err)
      })
    }
  }

  setLogSearch(value: string): void {
    this.update({ logSearch: value })
    this.scheduleLogReload()
  }

  setLogAuthor(value: string): void {
    this.update({ logAuthor: value })
    this.scheduleLogReload()
  }

  showUnpushedCommits(): void {
    this.setView('outbox')
  }

  private scheduleLogReload(): void {
    if (this.logDebounce !== null) clearTimeout(this.logDebounce)
    this.logDebounce = setTimeout(() => {
      this.logDebounce = null
      void this.loadLog(false)
    }, 250)
  }

  async loadMoreCommits(): Promise<void> {
    if (this.state.commitsLoading || this.state.logExhausted) return
    await this.loadLog(true)
  }

  async refreshLog(): Promise<void> {
    await this.loadLog(false)
  }

  setView(view: DeskView): void {
    const prev = this.state.view
    const syncLog = this.state.logSearch !== this.state.deskFilter
    this.update({ view })
    if (view === 'history' || view === 'outbox') {
      if (syncLog) this.update({ logSearch: this.state.deskFilter })
      const switched =
        (prev === 'outbox') !== (view === 'outbox') ||
        (prev !== 'history' && prev !== 'outbox')
      if (
        syncLog ||
        switched ||
        (this.state.commits.length === 0 && !this.state.commitsLoading)
      ) {
        this.update({ logExhausted: false })
        this.scheduleLogReload()
      }
    }
    if (view === 'conflicts') {
      const first = this.state.status?.files.find(f => f.kind === 'conflicted')
      if (first !== undefined && this.state.selectedFilePath === null) {
        void this.selectFile(first.path)
      }
    }
  }

  setDeskFilter(value: string): void {
    this.update({ deskFilter: value })
    if (
      (this.state.view === 'history' || this.state.view === 'outbox') &&
      value !== this.state.logSearch
    ) {
      this.update({ logSearch: value })
      this.scheduleLogReload()
    }
  }

  selectStash(index: number | null): void {
    this.update({ selectedStashIndex: index })
    if (index === null) {
      this.update({
        stashDiff: null,
        stashDiffError: null,
        stashDiffIndex: null
      })
      return
    }
    this.loadStashDiff(index)
  }

  loadStashDiff(index: number): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.update({ stashDiffIndex: index, stashDiff: '…', stashDiffError: null })
    void (async () => {
      try {
        const diff = await call('getStashDiff', repo.path, index)
        if (
          this.state.selectedRepo?.path === repo.path &&
          this.state.selectedStashIndex === index
        ) {
          this.update({ stashDiff: diff, stashDiffError: null })
        }
      } catch (err) {
        if (
          this.state.selectedRepo?.path === repo.path &&
          this.state.selectedStashIndex === index
        ) {
          this.update({
            stashDiff: null,
            stashDiffError: err instanceof Error ? err.message : String(err)
          })
        }
      }
    })()
  }

  private fileByPath(path: string): FileStatus | undefined {
    return this.state.status?.files.find(f => f.path === path)
  }

  async selectFile(path: string): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.update({
      selectedFilePath: path,
      selectedFileDiff: '…',
      selectedFileError: null,
      selectedFilePreview: null,
      selectedFileOldPreview: null,
      fileChecks: []
    })
    const entry = this.fileByPath(path)
    const preview: Promise<FilePreview | null> =
      entry?.kind === 'conflicted'
        ? Promise.resolve(null)
        : call('getPreview', repo.path, path).catch(() => null)

    const oid = this.state.status?.oid
    const wantsOld =
      entry !== undefined &&
      entry.kind !== 'conflicted' &&
      entry.kind !== 'new' &&
      oid !== undefined
    const oldPreview: Promise<FilePreview | null> = wantsOld
      ? call('getPreview', repo.path, path, oid).catch(() => null)
      : Promise.resolve(null)
    const checks: Promise<ReadonlyArray<DiffCheck>> =
      entry?.kind === 'conflicted'
        ? Promise.resolve([])
        : call('getDiffChecks', repo.path, path).catch(
            () => [] as DiffCheck[]
          )
    try {
      const diff = await call(
        'getPathDiff',
        repo.path,
        path,
        entry?.oldPath ?? undefined
      )
      if (this.state.selectedFilePath === path) {
        this.update({ selectedFileDiff: diff, selectedFileError: null })
      }
    } catch (err) {
      if (this.state.selectedFilePath === path) {
        this.update({
          selectedFileDiff: null,
          selectedFileError: err instanceof Error ? err.message : String(err)
        })
      }
    }
    const previewResult = await preview
    if (this.state.selectedFilePath === path) {
      this.update({ selectedFilePreview: previewResult })
    }
    const oldResult = await oldPreview
    if (this.state.selectedFilePath === path) {
      this.update({ selectedFileOldPreview: oldResult })
    }
    const checksResult = await checks
    if (this.state.selectedFilePath === path) {
      this.update({ fileChecks: checksResult })
    }
  }

  toggleCheck(path: string): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const draft = this.draftFor(repo.path)
    const checked = new Set(draft.checked)
    if (checked.has(path)) checked.delete(path)
    else checked.add(path)
    this.setDraft(repo.path, { checked })
  }

  setAllChecked(checked: boolean, paths?: readonly string[]): void {
    const repo = this.state.selectedRepo
    if (repo === null || this.state.status === null) return
    const target = paths ?? this.state.status.files.map(f => f.path)
    const next = new Set(this.draftFor(repo.path).checked)
    for (const path of target) {
      if (checked) next.add(path)
      else next.delete(path)
    }
    this.setDraft(repo.path, { checked: next })
  }

  private scopeToken = 0

  async recomputeScope(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const draft = this.state.drafts.get(repo.path)
    const checked = draft?.checked ?? new Set<string>()
    const stagedScope = new Set(
      (this.state.status?.files ?? []).filter(f => f.staged).map(f => f.path)
    )
    const scopeSet = new Set([...checked, ...stagedScope])
    if (scopeSet.size === 0) {
      this.update({ scopeAdds: 0, scopeDels: 0, scopeLoading: false })
      return
    }
    const token = ++this.scopeToken
    this.update({ scopeLoading: true })
    const paths = [...scopeSet]
    try {
      const diffs = await Promise.all(
        paths.map(p =>
          call('getPathDiff', repo.path, p, this.fileByPath(p)?.oldPath ?? undefined)
        )
      )
      if (token !== this.scopeToken) return
      let adds = 0
      let dels = 0
      for (const d of diffs) {
        for (const line of d.split('\n')) {
          if (line.startsWith('+') && !line.startsWith('+++')) adds += 1
          else if (line.startsWith('-') && !line.startsWith('---')) dels += 1
        }
      }
      this.update({ scopeAdds: adds, scopeDels: dels, scopeLoading: false })
    } catch {
      if (token === this.scopeToken) this.update({ scopeLoading: false })
    }
  }

  async stageAll(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null || this.state.status === null) return
    await this.runGit(async () => {
      await call('stagePaths', repo.path, this.state.status!.files.map(f => f.path))
    }, 'stage')
  }

  async unstageAll(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null || this.state.status === null) return
    await this.runGit(async () => {
      await call(
        'unstagePaths',
        repo.path,
        this.state.status!.files.map(f => f.path)
      )
    }, 'unstage')
  }

  toggleStaged(path: string): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const entry = this.fileByPath(path)
    if (entry === undefined) return
    void this.runGit(async () => {
      if (entry.staged) {
        await call('unstagePaths', repo.path, [path])
      } else {
        await call('stagePaths', repo.path, [path])
      }
    }, 'stage')
  }

  discardFile(path: string): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.update({
      confirm: {
        title: 'Discard changes',
        message: `Discard changes in "${path}"? This cannot be undone.`,
        confirmLabel: 'Discard',
        tone: 'danger',
        onConfirm: () => {
          this.update({ confirm: null })
          void this.discardPaths([path])
        }
      }
    })
  }

  discardAllChanges(): void {
    const repo = this.state.selectedRepo
    const files = this.state.status?.files ?? []
    if (repo === null || files.length === 0) return
    if (this.state.settings?.confirmDiscard === false) {
      void this.discardPaths(files.map(f => f.path))
      return
    }
    this.update({
      confirm: {
        title: 'Discard all changes',
        message: `Discard changes in all ${files.length} file${files.length === 1 ? '' : 's'}? This cannot be undone.`,
        confirmLabel: 'Discard all',
        tone: 'danger',
        onConfirm: () => {
          this.update({ confirm: null })
          void this.discardPaths(files.map(f => f.path))
        }
      }
    })
  }

  discardSelectedChanges(): void {
    const repo = this.state.selectedRepo
    const status = this.state.status
    if (repo === null || status === null) return
    const draft = this.draftFor(repo.path)
    const paths = status.files.filter(f => draft.checked.has(f.path)).map(f => f.path)
    if (paths.length === 0) return
    if (this.state.settings?.confirmDiscard === false) {
      void this.discardPaths(paths)
      return
    }
    this.update({
      confirm: {
        title: 'Discard selected changes',
        message: `Discard changes in the ${paths.length} selected file${paths.length === 1 ? '' : 's'}? This cannot be undone.`,
        confirmLabel: 'Discard selected',
        tone: 'danger',
        onConfirm: () => {
          this.update({ confirm: null })
          const checked = new Set(draft.checked)
          for (const p of paths) checked.delete(p)
          this.setDraft(repo.path, { checked })
          void this.discardPaths(paths)
        }
      }
    })
  }

  private async discardPaths(paths: ReadonlyArray<string>): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const entries = paths
      .map(p => this.fileByPath(p))
      .filter((e): e is FileStatus => e !== undefined)
    const expanded = new Set<string>(paths)
    for (const e of entries) {
      if (e.oldPath !== undefined) expanded.add(e.oldPath)
    }
    await this.runGit(async () => {
      await call('discardPaths', repo.path, [...expanded])
    }, 'discard')
    const selected = this.state.selectedFilePath
    if (selected !== null && expanded.has(selected)) {
      this.update({
        selectedFilePath: null,
        selectedFileDiff: null,
        selectedFileError: null,
        selectedFilePreview: null,
        selectedFileOldPreview: null
      })
    }
  }

  resolveConflict(
    path: string,
    side: 'ours' | 'theirs' | 'resolved'
  ): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    void this.runGit(async () => {
      await call('resolveConflict', repo.path, path, side)
    }, 'resolve')
  }

  startAiMerge(path: string): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    if (this.state.aiMerge !== null || this.state.aiBatch !== null) return
    if (aiLooksUnconfigured(this.state.settings)) {
      this.update({ showSettings: true, settingsAiNote: true })
      return
    }
    this.aiMergeSeq++
    this.update({
      aiMerge: { path, busy: true, questions: null, exchanges: [], error: null }
    })
    void this.runAiMerge(this.aiMergeSeq, path, [])
  }

  submitAiMerge(answers: ReadonlyArray<MergeAnswer>): void {
    const current = this.state.aiMerge
    const repo = this.state.selectedRepo
    if (current === null || repo === null || current.questions === null) return
    const exchanges: MergeExchange[] = [
      ...current.exchanges,
      { questions: current.questions, answers }
    ]
    this.aiMergeSeq++
    this.update({
      aiMerge: {
        ...current,
        busy: true,
        questions: current.questions,
        exchanges,
        error: null
      }
    })
    void this.runAiMerge(this.aiMergeSeq, current.path, exchanges)
  }

  retryAiMerge(): void {
    const current = this.state.aiMerge
    const repo = this.state.selectedRepo
    if (current === null || repo === null || current.busy) return
    this.aiMergeSeq++
    this.update({ aiMerge: { ...current, busy: true, error: null } })
    void this.runAiMerge(this.aiMergeSeq, current.path, current.exchanges)
  }

  closeAiMerge(): void {
    const current = this.state.aiMerge
    const repo = this.state.selectedRepo
    this.aiMergeSeq++
    if (current !== null && repo !== null && current.busy) {
      void call('cancelAiResolve', repo.path, current.path).catch(
        () => undefined
      )
    }
    this.update({ aiMerge: null })
  }

  private aiMergeSeq = 0

  private async runAiMerge(
    seq: number,
    path: string,
    exchanges: ReadonlyArray<MergeExchange>
  ): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const mine = (): boolean => this.aiMergeSeq === seq
    try {
      const outcome = await call('aiResolveConflict', repo.path, path, exchanges)
      if (!mine()) return
      if (outcome.kind === 'ask') {
        this.update({
          aiMerge: { path, busy: false, questions: outcome.questions, exchanges, error: null }
        })
        return
      }
      this.update({ aiMerge: null })
      await this.refresh()
      if (this.state.selectedFilePath === path) void this.selectFile(path)
      const note =
        outcome.summary.length > 160
          ? outcome.summary.slice(0, 157) + '…'
          : outcome.summary
      this.toast('success', `AI merged ${path} — ${note}`)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (message === 'cancelled' || !mine()) return
      const current = this.state.aiMerge
      if (current !== null && current.path === path) {
        this.update({ aiMerge: { ...current, busy: false, error: message } })
      } else {
        this.toast('error', message)
      }
    }
  }

  resolveAllConflictsWithAi(): void {
    const repo = this.state.selectedRepo
    const status = this.state.status
    if (repo === null || status === null) return
    if (this.state.aiMerge !== null || this.state.aiBatch !== null) return
    if (this.state.busy !== null) return
    if (aiLooksUnconfigured(this.state.settings)) {
      this.update({ showSettings: true, settingsAiNote: true })
      return
    }
    const paths = conflictedPaths(status)
    if (paths.length === 0) return
    this.aiBatchSeq++
    this.update({
      aiBatch: { total: paths.length, current: paths[0], outcomes: [] }
    })
    void this.runAiBatch(this.aiBatchSeq, repo.path, paths)
  }

  stopAiBatch(): void {
    const current = this.state.aiBatch
    const repo = this.state.selectedRepo
    if (current === null || repo === null) return
    this.aiBatchSeq++
    void call('cancelAiResolve', repo.path, current.current).catch(
      () => undefined
    )
    const report = summarizeAiBatch(current.outcomes, current.total, 'stopped')
    this.update({ aiBatch: null })
    this.toast(report.tone, report.message)
  }

  private aiBatchSeq = 0

  private supersedeAiWork(): void {
    const batch = this.state.aiBatch
    const repo = this.state.selectedRepo
    this.aiMergeSeq++
    this.aiBatchSeq++
    if (repo !== null) {
      void call('cancelGenerateCommitMessage', repo.path).catch(() => undefined)
      if (batch !== null) {
        void call('cancelAiResolve', repo.path, batch.current).catch(
          () => undefined
        )
      }
    }
  }

  private async runAiBatch(
    seq: number,
    repoPath: string,
    paths: ReadonlyArray<string>
  ): Promise<void> {
    const mine = (): boolean => this.aiBatchSeq === seq
    const outcomes: AiBatchOutcome[] = []
    for (const path of paths) {
      if (!mine()) return
      this.update({
        aiBatch: { total: paths.length, current: path, outcomes: [...outcomes] }
      })
      try {
        const outcome = await call('aiResolveConflict', repoPath, path, [], true)
        outcomes.push(
          outcome.kind === 'resolved'
            ? { path, kind: 'resolved', detail: outcome.summary }
            : {
                path,
                kind: 'asked',
                detail: 'The agent refused to guess without an answer.'
              }
        )
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        if (message === 'cancelled' || !mine()) return
        outcomes.push({
          path,
          kind: 'failed',
          detail: message.replace(/:\s*\{[\s\S]*\}$/, '.').slice(0, 160)
        })
      }
    }
    if (!mine()) return
    this.update({ aiBatch: null })
    await this.refresh()
    const selected = this.state.selectedFilePath
    if (
      selected !== null &&
      outcomes.some(o => o.path === selected && o.kind === 'resolved')
    ) {
      void this.selectFile(selected)
    }
    const report = summarizeAiBatch(outcomes, paths.length)
    this.toast(report.tone, report.message)
  }

  continueWorkflow(kind: WorkflowKind): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    void this.runGit(async () => {
      await call('continueOperation', repo.path, kind)
    }, 'continue').then(() => void this.refreshStashes())
  }

  abortWorkflow(kind: WorkflowKind): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.update({
      confirm: {
        title: 'Abort this operation',
        message:
          kind === 'merge'
            ? 'Abort the merge? Your working tree returns to the state before the merge started.'
            : kind === 'rebase'
              ? 'Abort the rebase? The branch returns to where it was before the rebase.'
              : 'Abort the operation and restore the working tree?',
        confirmLabel: 'Abort',
        tone: 'danger',
        onConfirm: () => {
          this.update({ confirm: null })
          if (this.state.aiBatch !== null || this.state.aiMerge !== null) {
            this.supersedeAiWork()
            this.update({ aiBatch: null, aiMerge: null })
          }
          void this.runGit(async () => {
            await call('abortOperation', repo.path, kind)
          }, 'abort')
        }
      }
    })
  }

  async revealFile(path: string): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    await this.guarded(() => call('revealInFolder', repo.path, path), 'reveal')
  }

  async refreshExternalApps(force = false): Promise<void> {
    if (!force && this.state.externalApps.length > 0) return
    try {
      const apps = await call('listExternalApps', force)
      this.update({ externalApps: apps })
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async openInApp(appId: string): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    await this.guarded(
      () => call('openInExternalApp', repo.path, appId),
      'open-in'
    )
  }

  async openInDefaultEditor(): Promise<void> {
    await this.refreshExternalApps()
    const first = this.state.externalApps[0]
    if (first === undefined) {
      this.toast('error', 'No external editor was detected on this machine.')
      return
    }
    await this.openInApp(first.id)
    this.toast('success', `Opened in ${first.label}.`)
  }

  async openWithPicker(): Promise<void> {
    await this.refreshExternalApps()
    this.update({ openWithOpen: true })
  }

  setOpenWithOpen(open: boolean): void {
    this.update({ openWithOpen: open })
  }

  setShortcutsOpen(open: boolean): void {
    this.update({ shortcutsOpen: open })
  }

  setRepoSettingsOpen(open: boolean): void {
    this.update({ repoSettingsOpen: open })
  }

  setAckOpen(open: boolean): void {
    this.update({ ackOpen: open })
  }

  dismissTerms(): void {
    this.update({ firstRun: null })
  }

  dismissGitMissing(): void {
    this.update({ gitMissing: false })
  }

  async acceptTerms(): Promise<void> {
    this.update({ firstRun: null })
    try {
      const settings = await call('saveSettings', { firstRunSeen: true })
      this.update({ settings })
    } catch {

    }
  }

  async checkGit(): Promise<void> {
    try {
      const result = await call('checkGitAvailable')
      this.update({ gitMissing: !result.available })
    } catch {
      this.update({ gitMissing: true })
    }
  }

  async submitGitAuth(username: string, password: string): Promise<void> {
    const prompt = this.state.authPrompt
    if (prompt === null) return
    try {
      await call('approveGitCredential', prompt.repoPath, username, password)
      this.update({ authPrompt: null })
      this.toast(
        'success',
        'Credentials stored with Git Credential Manager — retry the operation.'
      )
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  closeAuthPrompt(): void {
    this.update({ authPrompt: null })
  }

  async openReflog(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.update({ reflogOpen: true, reflogEntries: [], reflogLoading: true })
    try {
      const entries = await call('getReflog', repo.path)
      this.update({ reflogEntries: entries, reflogLoading: false })
    } catch (err) {
      this.update({ reflogOpen: false, reflogLoading: false })
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  setReflogOpen(open: boolean): void {
    this.update({ reflogOpen: open })
  }

  async checkLfs(repoPath: string): Promise<void> {
    try {
      const status = await call('checkLfs', repoPath)
      if (!status.hasAttributes || status.installed) return
      try {
        await call('initLfs', repoPath)
        this.toast('success', 'Git LFS filters installed for this repository.')
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        if (isLfsMissingError(message)) {
          this.update({ lfsMissing: true })
        } else {
          this.toast('error', message)
        }
      }
    } catch {

    }
  }

  async trustCertificate(): Promise<void> {
    const prompt = this.state.certPrompt
    if (prompt === null) return
    try {
      await call('trustGitCertificate', prompt.repoPath)
      this.update({ certPrompt: null })
      this.toast(
        'success',
        'Certificate accepted for this repository — retry the operation.'
      )
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  closeCertPrompt(): void {
    this.update({ certPrompt: null })
  }

  setLfsMissing(missing: boolean): void {
    this.update({ lfsMissing: missing })
  }

  async openSubmodules(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.update({ submodulesOpen: true, submodulesLoading: true })
    try {
      const submodules = await call('getSubmoduleStatus', repo.path)
      this.update({ submodules, submodulesLoading: false })
    } catch (err) {
      this.update({ submodulesLoading: false })
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  setSubmodulesOpen(open: boolean): void {
    this.update({ submodulesOpen: open })
  }

  async updateSubmodulesNow(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null || this.refuseIfBusy()) return
    this.update({ busy: 'submodules' })
    try {
      await call('updateSubmodules', repo.path)
      this.update({ busy: null })
      this.toast('success', 'Submodules updated.')
      await this.openSubmodules()
    } catch (err) {
      this.update({ busy: null })
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async openCopilotApp(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    try {
      const result = await call('openInCopilotApp', repo.path)
      if (result.kind === 'not-found') {
        this.update({ copilotAppNotFound: true })
      } else if (result.kind === 'launch-failed') {
        this.toast('error', result.message)
      }
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  closeCopilotAppNotFound(): void {
    this.update({ copilotAppNotFound: false })
  }

  private maybeShowThankYou(): void {
    const settings = this.state.settings
    if (settings === null || settings.thankYouSeen) return
    if (this.state.repositories.length === 1) {
      this.update({ thankYouOpen: true })
    }
  }

  async acceptThankYou(): Promise<void> {
    this.update({ thankYouOpen: false })
    try {
      const settings = await call('saveSettings', { thankYouSeen: true })
      this.update({ settings })
    } catch {

    }
  }

  setThankYouOpen(open: boolean): void {
    this.update({ thankYouOpen: open })
  }

  async installCli(): Promise<void> {
    this.update({
      confirm: {
        title: "Install the 'github' command?",
        message:
          'Writes github.bat / github shims into Aspen\u2019s bin folder and adds that folder to your user PATH (Windows), so `github open <path>` and `github clone <url>` work from any terminal.',
        confirmLabel: 'Install',
        onAlt: () => this.update({ confirm: null }),
        onConfirm: () => {
          this.update({ confirm: null })
          void (async (): Promise<void> => {
            try {
              const result = await call('installCliShim')
              this.toast(
                'success',
                result.pathUpdated
                  ? `Installed into ${result.dir} and added to your user PATH.`
                  : `Installed into ${result.dir}. Add that folder to your PATH to use it.`
              )
            } catch (err) {
              this.toast(
                'error',
                err instanceof Error ? err.message : String(err)
              )
            }
          })()
        }
      }
    })
  }

  async uninstallCli(): Promise<void> {
    this.update({
      confirm: {
        title: "Uninstall the 'github' command?",
        message:
          'Removes the github shims from Aspen\u2019s bin folder and the folder from your user PATH (Windows).',
        confirmLabel: 'Uninstall',
        tone: 'danger',
        onAlt: () => this.update({ confirm: null }),
        onConfirm: () => {
          this.update({ confirm: null })
          void (async (): Promise<void> => {
            try {
              const result = await call('uninstallCliShim')
              this.toast(
                'success',
                `Removed the shims from ${result.dir}.`
              )
            } catch (err) {
              this.toast(
                'error',
                err instanceof Error ? err.message : String(err)
              )
            }
          })()
        }
      }
    })
  }

  async addDroppedPaths(paths: ReadonlyArray<string>): Promise<void> {
    const dirs = paths.filter(p => p.trim().length > 0)
    if (dirs.length === 0) return
    try {
      const result = await call('addRepositories', dirs)
      const repositories = await call('listRepositories')
      this.update({ repositories })
      const parts: string[] = []
      if (result.added.length > 0) {
        parts.push(`added ${result.added.map(r => r.name).join(', ')}`)
      }
      if (result.skipped.length > 0) {
        parts.push(`already listed ${result.skipped.length}`)
      }
      if (result.failed.length > 0) {
        parts.push(
          `failed ${result.failed.map(f => f.error).join('; ').slice(0, 160)}`
        )
      }
      this.toast(
        result.failed.length > 0 && result.added.length === 0
          ? 'error'
          : 'success',
        parts.length > 0 ? parts.join(' · ') : 'Nothing to add.'
      )
      this.maybeShowThankYou()
      if (result.added.length > 0 && this.state.selectedRepo === null) {
        const first = repositories.find(
          r => !r.missing && r.path === result.added[0]?.path
        )
        if (first !== undefined) await this.selectRepo(first)
      }
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  setHookFailed(message: string | null): void {
    this.update({ hookFailed: message })
  }

  async saveRepoAlias(alias: string): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    try {
      await call('setRepositoryAlias', repo.id, alias)
      const repositories = await call('listRepositories')
      this.update({ repositories })
      this.toast(
        'success',
        alias.trim().length > 0
          ? `Renamed to "${alias.trim()}".`
          : 'Alias cleared.'
      )
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async relocateTo(newPath: string): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    try {
      const moved = await call('relocateRepository', repo.id, newPath)
      const repositories = await call('listRepositories')
      this.update({ repositories, repoSettingsOpen: false })
      await this.selectRepo(moved)
      this.toast('success', `Moved to ${moved.path}.`)
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  setDeskStatusFilter(filter: DeskStatusFilter): void {
    this.update({ deskStatusFilter: filter })
  }

  toggleDeskFilterBar(): void {
    this.update({ deskFilterBarOpen: !this.state.deskFilterBarOpen })
  }

  openDeskFilterBar(): void {
    if (!this.state.deskFilterBarOpen) this.update({ deskFilterBarOpen: true })
  }

  async ensureRecentSummaries(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    if (this.state.recentSummaries.length > 0) return
    try {
      const commits = await call('getLog', repo.path, { maxCount: 50 })
      const seen = new Set<string>()
      const summaries: string[] = []
      for (const c of commits) {
        const s = c.summary.trim()
        if (s.length === 0 || seen.has(s)) continue
        seen.add(s)
        summaries.push(s)
      }
      this.update({ recentSummaries: summaries })
    } catch {

    }
  }

  private terminalOf(repoId: string): RepoTerminalState {
    const existing = this.state.terminals[repoId]
    if (existing !== undefined) return existing
    return { open: false, strip: emptyStrip }
  }

  private writeTerminal(repo: Repository, entry: RepoTerminalState): void {
    const terminals = { ...this.state.terminals, [repo.id]: entry }
    writeTerminals(terminals)
    this.update({ terminals })
  }

  toggleTerminal(): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const current = this.terminalOf(repo.id)
    const next = !current.open
    const strip = !next && current.strip.tabs.length === 0 ? emptyStrip : current.strip
    this.writeTerminal(repo, { ...current, open: next, strip })
    if (!next) void this.refresh({ silent: true })
  }

  updateTerminalStrip(strip: TabStrip): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const current = this.terminalOf(repo.id)
    this.writeTerminal(repo, {
      ...current,
      strip,
      open: strip.tabs.length > 0 ? current.open : false
    })
  }

  async openFile(path: string): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    await this.guarded(() => call('openFile', repo.path, path), 'open')
  }

  async copyText(text: string, label?: string): Promise<void> {
    await this.guarded(
      async () => {
        await call('writeClipboard', text)
      },
      'copy'
    )
    this.toast('info', `${label ?? 'Copied'} to clipboard.`)
  }

  async ignoreFile(path: string, request: IgnoreRequest): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const outcome: { value: GitignoreResult | null } = { value: null }
    await this.guarded(async () => {
      outcome.value = await call('addToGitignore', repo.path, path, request)
    }, 'ignore')
    const result = outcome.value
    if (result !== null) {
      if (result.appended.length === 0) {
        this.toast('info', 'Already in .gitignore.')
      } else {
        const tracked =
          result.trackedInScope > 0
            ? ` ${result.trackedInScope} tracked file${
                result.trackedInScope === 1 ? '' : 's'
              } in scope stay${result.trackedInScope === 1 ? 's' : ''} tracked.`
            : ''
        this.toast(
          'info',
          `Added ${result.appended.length} ignore rule${
            result.appended.length === 1 ? '' : 's'
          } to .gitignore.${tracked}`
        )
      }
    }
    await this.refresh()
  }

  async viewOnGitHub(target: GitHubTarget): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    await this.guarded(() => call('viewOnGitHub', repo.path, target), 'open')
  }

  async addRemote(url: string): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    await this.guarded(async () => {
      await call('addRemote', repo.path, url)
      this.update({ remoteUrl: url.trim() })
    }, 'remote')
  }

  async setRemoteUrl(url: string): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    await this.guarded(async () => {
      await call('setRemoteUrl', repo.path, url)
      this.update({ remoteUrl: url.trim() })
      this.toast('success', 'Origin remote updated.')
    }, 'remote')
  }

  private async guarded(
    fn: () => Promise<void>,
    busyKey: string
  ): Promise<void> {
    if (this.refuseIfBusy()) return
    this.update({ busy: busyKey })
    try {
      await fn()
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    } finally {
      this.update({ busy: null })
    }
  }

  setSummary(value: string): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.setDraft(repo.path, { summary: value })
  }

  setDescription(value: string): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.setDraft(repo.path, { description: value })
  }

  async commit(): Promise<void> {
    const repo = this.state.selectedRepo
    const status = this.state.status
    if (repo === null || status === null || this.state.busy !== null) return
    const draft = this.draftFor(repo.path)
    const summary = draft.summary.trim()
    const description = draft.description

    if (summary.length === 0) {
      this.toast('error', 'Enter a commit summary first.')
      return
    }
    const staged = status.files.filter(f => f.staged).map(f => f.path)
    const selected = [...draft.checked]
    if (selected.length === 0 && staged.length === 0 && this.state.amend === null) {
      this.toast('error', 'Nothing to commit — stage some files or tick at least one.')
      return
    }
    if (this.identityMissing()) {
      this.toast(
        'error',
        'Set your git author name and email in the changes panel before committing.'
      )
      return
    }

    if (status.conflictCount > 0) {
      this.update({
        confirm: {
          title: 'Commit conflicted files?',
          message: `${status.conflictCount} file${status.conflictCount === 1 ? '' : 's'} still ${status.conflictCount === 1 ? 'has' : 'have'} merge conflicts. GitHub Desktop asks before committing these.`,
          confirmLabel: 'Commit anyway',
          tone: 'danger',
          onAlt: () => this.update({ confirm: null }),
          onConfirm: () => {
            this.update({ confirm: null })
            void this.runCommit(
              repo.path,
              summary,
              description,
              selected,
              staged
            )
          }
        }
      })
      return
    }

    this.update({ busy: 'commit' })
    const large = await call('getLargeFiles', repo.path).catch(
      () => [] as LargeFile[]
    )
    if (this.state.selectedRepo?.path !== repo.path) {
      this.update({ busy: null })
      return
    }
    if (large.length > 0) {
      this.update({
        busy: null,
        confirm: {
          title: 'Some files exceed GitHub\u2019s limit',
          message: `These files are larger than GitHub's ${GITHUB_FILE_LIMIT_MB} MB per-file limit and may be rejected when you push:\n${formatLargeFiles(large)}`,
          confirmLabel: 'Commit anyway',
          onAlt: () => this.update({ confirm: null }),
          onConfirm: () => {
            this.update({ confirm: null })
            void this.runCommit(
              repo.path,
              summary,
              description,
              selected,
              staged
            )
          }
        }
      })
      return
    }

    await this.runCommit(repo.path, summary, description, selected, staged)
  }

  private async runCommit(
    repoPath: string,
    summary: string,
    descriptionDraft: string,
    selected: ReadonlyArray<string>,
    staged: ReadonlyArray<string>
  ): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null || repo.path !== repoPath) {
      if (this.state.busy === 'commit') this.update({ busy: null })
      return
    }
    this.update({ busy: 'commit' })
    const trailerBlock = buildCoAuthorTrailers(this.state.coAuthors)
    const description = appendTrailers(descriptionDraft, trailerBlock)
    try {
      const sha =
        this.state.amend === null
          ? await call(
              'commitPaths',
              repo.path,
              summary,
              description,
              selected,
              staged
            )
          : await call(
              'amendCommit',
              repo.path,
              summary,
              description,
              selected,
              this.state.amend?.sha ?? ''
            )

      this.setDraft(repo.path, {
        summary: '',
        description: '',
        checked: new Set()
      })
      const wasAmend = this.state.amend !== null
      this.update({
        busy: null,
        amend: null,
        recentSummaries: [
          summary,
          ...this.state.recentSummaries.filter(s => s !== summary)
        ].slice(0, 100),
        lastCommit: {
          sha,
          summary,
          description,
          paths: wasAmend ? selected : [...new Set([...staged, ...selected])],
          unpushed: true
        }
      })
      this.toast(
        'success',
        `${wasAmend ? 'Amended' : 'Committed'} ${sha.slice(0, 7)} — ${summary.slice(0, 60)}`,
        wasAmend
          ? undefined
          : [{ label: 'Undo', onClick: () => this.undoCommit() }]
      )
      this.celebrate('commit')
      await this.refresh()
      void this.refreshBranches()
      void this.refreshStashes()
      if (this.state.view === 'history' || this.state.view === 'outbox') void this.loadLog(false)
      if (this.state.settings?.pushAfterCommit === true) {
        await this.doSync('push')
      }
    } catch (err) {
      this.update({ busy: null })
      const message = err instanceof Error ? err.message : String(err)
      if (isHookFailure(message)) {
        this.update({ hookFailed: message })
      } else {
        this.toast('error', message)
      }
    }
  }

  private identityMissing(): boolean {
    const identity = this.state.identity
    return (
      identity !== null &&
      (identity.name === null || identity.email === null)
    )
  }

  async editLastCommit(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    try {
      const [latest] = await call('getLog', repo.path, { maxCount: 1 })
      if (latest === undefined) {
        this.toast('error', 'This repository has no commits yet.')
        return
      }
      const files = await call('getCommitFiles', repo.path, latest.sha)
      this.update({
        view: 'review',
        amend: { sha: latest.sha, summary: latest.summary, description: latest.body }
      })
      this.setDraft(repo.path, {
        summary: latest.summary,
        description: latest.body,
        checked: new Set(files.map(f => f.path))
      })
      this.toast('info', `Editing ${latest.sha.slice(0, 7)} — press Commit to replace it.`)
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  cancelAmend(): void {
    this.update({ amend: null })
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.setDraft(repo.path, { summary: '', description: '', checked: new Set() })
  }

  undoCommit(): void {
    const last = this.state.lastCommit
    if (last !== null) {
      this.confirmUncommit(
        last.sha,
        last.summary,
        last.description,
        last.paths,
        last.unpushed
      )
      return
    }
    const head = this.state.status?.oid ?? ''
    const tip =
      head.length > 0
        ? this.state.commits.find(c => sameCommitSha(c.sha, head))
        : undefined
    if (tip === undefined) {
      void this.undoLoadedHead()
      return
    }
    if (tip.isMerge) {
      this.toast(
        'error',
        'The latest commit is a merge — revert it instead of undoing it.'
      )
      return
    }
    this.confirmUncommit(tip.sha, tip.summary, tip.body, null, tip.unpushed)
  }

  private async undoLoadedHead(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) {
      this.toast('error', 'There is no commit to undo.')
      return
    }
    try {
      const [latest] = await call('getLog', repo.path, { maxCount: 1 })
      if (this.state.selectedRepo?.path !== repo.path) return
      if (latest === undefined) {
        this.toast('error', 'There is no commit to undo.')
        return
      }
      const head = this.state.status?.oid ?? ''
      if (head.length > 0 && !sameCommitSha(latest.sha, head)) {
        this.toast('error', 'There is no commit to undo.')
        return
      }
      if (latest.isMerge) {
        this.toast(
          'error',
          'The latest commit is a merge — revert it instead of undoing it.'
        )
        return
      }
      this.confirmUncommit(latest.sha, latest.summary, latest.body, null, true)
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  uncommitSelectedCommit(): void {
    const commit = this.state.selectedCommit
    if (this.state.selectedRepo === null || commit === null) {
      this.toast('error', 'Select a commit first.')
      return
    }
    this.uncommit(commit)
  }

  uncommit(commit: CommitInfo): void {
    if (this.state.selectedRepo === null) {
      this.toast('error', 'Open a repository first.')
      return
    }
    if (commit.isMerge) {
      this.toast(
        'error',
        'This is a merge commit; uncommitting it would flatten the merge. Revert it instead.'
      )
      return
    }
    this.confirmUncommit(
      commit.sha,
      commit.summary,
      commit.body,
      null,
      commit.unpushed
    )
  }

  uncommitAllUnpushed(): void {
    const repo = this.state.selectedRepo
    if (repo === null) {
      this.toast('error', 'Open a repository first.')
      return
    }
    void this.confirmUncommitAll(repo.path)
  }

  private async confirmUncommitAll(repoPath: string): Promise<void> {
    if (this.refuseIfBusy()) return
    let outgoing: CommitInfo[]
    try {
      outgoing = await call('getLog', repoPath, { unpushed: 'only', maxCount: 300 })
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
      return
    }
    if (this.state.selectedRepo?.path !== repoPath) return
    if (outgoing.length === 0) {
      this.toast('info', 'Nothing is waiting to be undone.')
      return
    }
    const newest = outgoing[0]
    if (newest === undefined) return
    const head = this.state.status?.oid ?? ''
    if (head.length > 0 && !sameCommitSha(newest.sha, head)) {
      this.toast(
        'error',
        'The current commit is not the newest unpushed commit, so they cannot be undone together.'
      )
      return
    }
    const rest = outgoing.slice(1)
    const description =
      rest.length === 0
        ? newest.body
        : [
            newest.body,
            'Previously unpushed commits folded into this one:',
            ...rest.map(c => `- ${c.summary}`)
          ]
          .filter(p => p.length > 0)
          .join('\n\n')
    this.update({
      confirm: {
        title: `Uncommit all ${outgoing.length === 1 ? 'unpushed commit' : `${outgoing.length} unpushed commits`}?`,
        message:
          `All ${outgoing.length === 1 ? 'commit' : `${outgoing.length} commits`} waiting to be pushed will be removed from history. ` +
          'Their changes come back to Review as staged files, and the newest message goes back to the commit box' +
          (rest.length > 0
            ? ` with the other ${rest.length} listed under it`
            : '') +
          '.',
        confirmLabel: 'Uncommit all',
        onConfirm: () => {
          this.update({ confirm: null })
          void (async () => {
            const ok = await this.runGit(async () => {
              await call('uncommitAllUnpushed', repoPath, newest.sha)
            }, 'undo')
            if (!ok) return
            const current = this.state.selectedRepo
            if (current === null || current.path !== repoPath) return
            this.setDraft(current.path, {
              summary: newest.summary,
              description,
              checked: new Set()
            })
            this.update({ lastCommit: null, amend: null, view: 'review' })
            void this.loadLog(false)
            void this.refresh()
          })()
        }
      }
    })
  }

  private confirmUncommit(
    sha: string,
    summary: string,
    description: string,
    paths: ReadonlyArray<string> | null,
    unpushed: boolean
  ): void {
    const repo = this.state.selectedRepo
    if (repo === null) {
      this.toast('error', 'Open a repository first.')
      return
    }
    const head = this.state.status?.oid ?? ''
    const isTip = head.length > 0 && sameCommitSha(head, sha)
    const pushed = !unpushed
    this.update({
      confirm: {
        title: 'Uncommit this commit?',
        message:
          `"${summary.slice(0, 70)}" will be removed from history. ` +
          (isTip
            ? 'Its changes come back to Review as staged files and its message goes back to the commit box'
            : 'Later commits will be rewritten onto its parent, and its changes come back to Review as staged files with its message in the commit box') +
          (pushed
            ? ' — it was already pushed, so your next push will need a force-push.'
            : '.'),
        confirmLabel: 'Uncommit',
        onConfirm: () => {
          this.update({ confirm: null })
          void (async () => {
            let scope = paths
            if (scope === null) {
              try {
                const files = await call('getCommitFiles', repo.path, sha)
                scope = files.map(f => f.path)
              } catch (err) {
                this.toast(
                  'error',
                  err instanceof Error ? err.message : String(err)
                )
                return
              }
            }
            const ok = await this.runGit(async () => {
              await call(isTip ? 'undoLastCommit' : 'uncommitCommit', repo.path, sha)
            }, 'undo')
            if (!ok) return
            this.setDraft(repo.path, {
              summary,
              description,
              checked: new Set(scope)
            })
            this.update({ lastCommit: null, amend: null, view: 'review' })
            void this.loadLog(false)
          })()
        }
      }
    })
  }

  async generateCommitMessage(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const draft = this.draftFor(repo.path)

    const genStaged = (this.state.status?.files ?? [])
      .filter(f => f.staged)
      .map(f => f.path)
    const genSelected = [...draft.checked]
    const scope =
      genStaged.length === 0
        ? genSelected
        : [...new Set([...genStaged, ...genSelected])]
    if (scope.length === 0) {
      this.toast('error', 'Stage or select at least one file to describe first.')
      return
    }

    const settings = this.state.settings
    if (aiLooksUnconfigured(settings)) {
      if (settings?.hintsEnabled === true) {
        this.update({ showSettings: true, settingsAiNote: true })
      } else {
        this.toast(
          'error',
          'The AI agent has no endpoint configured — set one in Preferences first.'
        )
      }
      return
    }

    const hasUserText =
      draft.summary.trim().length > 0 || draft.description.trim().length > 0

    if (
      hasUserText &&
      settings?.confirmOverrideWithGeneratedMessage === true
    ) {
      this.update({
        confirm: {
          title: 'Replace commit message?',
          message:
            'You already typed a commit message. Generating one will replace your summary and description.',
          confirmLabel: 'Replace',
          tone: 'danger',
          onConfirm: () => {
            this.update({ confirm: null })
            void this.runGeneration(repo.path, scope)
          }
        }
      })
      return
    }

    await this.runGeneration(repo.path, scope)
  }

  private async runGeneration(
    repoPath: string,
    paths: ReadonlyArray<string>
  ): Promise<void> {
    this.update({ aiBusy: true })
    try {
      const result = await call('generateCommitMessage', repoPath, paths)
      const drafts = new Map(this.state.drafts)
      const draft = this.draftFor(repoPath)
      const next = { ...draft, summary: result.title, description: result.description }
      drafts.set(repoPath, next)
      this.update({ drafts, aiBusy: false })
      this.persistDraft(repoPath, next)
    } catch (err) {
      this.update({ aiBusy: false })
      const message = err instanceof Error ? err.message : String(err)
      if (message === 'cancelled') {
        this.toast('info', 'Generation cancelled.')
      } else {
        this.toast('error', message)
      }
    }
  }

  cancelGeneration(): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    void call('cancelGenerateCommitMessage', repo.path).catch(() => undefined)
  }

  async doSync(op: 'fetch' | 'pull' | 'push'): Promise<boolean> {
    const repo = this.state.selectedRepo
    if (repo === null || this.refuseIfBusy()) return false
    this.update({ busy: op })
    try {
      const output = await call(op, repo.path)
      this.update({ busy: null, pushNeedsPull: false })
      this.clearAttentionIf('push-rejected')
      const lines = output
        .split('\n')
        .map(l => l.trim())
        .filter(l => l.length > 0)
      const summary = lines.length > 0 ? lines[lines.length - 1] : 'Done.'
      const done =
        op === 'fetch' ? 'Fetched' : op === 'pull' ? 'Pulled' : 'Pushed'
      if (op === 'push') {
        this.toast(
          'success',
          `Pushed — ${summary.slice(0, 140)}`,
          [{ label: 'Create Pull Request', onClick: () => void this.createPullRequest() }]
        )
        this.celebrate('push')
      } else {
        this.toast('success', `${done} — ${summary.slice(0, 140)}`)
      }
      if (this.state.settings?.notificationsEnabled === true) {
        void call(
          'showNotification',
          'Aspen',
          `${done} — ${summary.slice(0, 140)}`
        )
      }
      await this.refresh()
      void this.refreshBranches()
      void this.refreshStashes()

      if (op === 'pull') {
        void call('updateSubmodules', repo.path).catch(() => undefined)
      }
      if (this.state.view === 'history' || this.state.view === 'outbox') void this.loadLog(false)
      return true
    } catch (err) {
      this.update({
        busy: null,
        ...(op === 'pull' ? { pushNeedsPull: false } : {})
      })
      const message = err instanceof Error ? err.message : String(err)
      if (isAuthFailure(message)) {
        this.update({ authPrompt: { repoPath: repo.path, message } })
      }
      if (isCertFailure(message)) {
        this.update({ certPrompt: { repoPath: repo.path, message } })
      }

      if (op === 'push') {
        const secrets = extractSecretScanningResults(message)
        if (secrets.length > 0) {
          this.update({ secretScanPush: secrets })
          await this.refresh()
          return false
        }
      }
      let conflictedNow = false
      if (isNoOriginMessage(message)) {
        this.toast('error', message, [
          { label: 'Publish repository…', onClick: () => void this.openPublishDialog() }
        ])
      } else if (op === 'push' && isNeedsPullRejectionMessage(message)) {
        if (this.state.selectedRepo?.path === repo.path) {
          void call('fetch', repo.path).catch(() => undefined)
          this.update({ pushNeedsPull: true })
          this.raiseAttention(
            pushRejectedAttention(() => {
              void this.pullThenPush()
            })
          )
          await this.refresh()
        }
      } else if (op === 'push' && isNeedsForkRejectionMessage(message)) {
        this.toast(
          'error',
          'No write access to this repository — fork it and push to your fork.',
          [{ label: 'Create Fork', onClick: () => void this.openForkDialog() }]
        )
      } else {
        if (op === 'pull') {
          const branch = this.state.status?.branch ?? ''
          this.attentionCause =
            branch.length > 0 ? pullAttentionCause(branch) : null
        }
        await this.refresh()
        conflictedNow = (this.state.status?.conflictCount ?? 0) > 0
        if (op !== 'pull' || !conflictedNow) {
          this.toast('error', message)
          this.attentionCause = null
        }
      }
      if (conflictedNow && this.state.status !== null) {
        this.maybeRaiseConflicts(this.state.status, true)
      }
      return false
    }
  }

  async pullThenPush(): Promise<void> {
    if (!(await this.doSync('pull'))) return
    await this.doSync('push')
  }

  async openForkDialog(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) {
      this.toast('info', 'Select a repository to fork first.')
      return
    }
    try {
      const preflight = await call('forkPreflight', repo.path)
      this.update({ showFork: true, forkPreflight: preflight })
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  closeForkDialog(): void {
    this.update({ showFork: false })
  }

  async createFork(accountId: string): Promise<void> {
    const repo = this.state.selectedRepo
    const pre = this.state.forkPreflight
    if (repo === null || pre === null || this.refuseIfBusy()) return
    this.update({ busy: 'fork' })
    try {
      const fork = await call('forkRepository', repo.path, accountId)
      this.update({
        busy: null,
        showFork: false,
        forkPreflight: null,
        pushNeedsPull: false,
        remoteUrl: fork.cloneUrl
      })
      this.toast(
        'success',
        `Forked ${pre.parentFullName} — your branch is on ${fork.fullName}.`,
        [{ label: 'Create Pull Request', onClick: () => void this.createPullRequest() }]
      )
      await this.refresh()
      void this.refreshBranches()
    } catch (err) {
      this.update({ busy: null })
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async createPullRequest(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) {
      this.toast('info', 'Select a repository first.')
      return
    }
    try {
      await call('createPullRequest', repo.path)
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  private restartAutoFetchTimer(): void {
    if (this.autoFetchTimer !== null) {
      clearInterval(this.autoFetchTimer)
      this.autoFetchTimer = null
    }
    const every = autoFetchDelayMs(this.state.settings?.autoFetchMinutes)
    if (every === null) return
    this.autoFetchTimer = setInterval(() => void this.autoFetch(), every)
  }

  async autoFetch(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const skip = autoFetchSkipReason({
      autoFetchMinutes: this.state.settings?.autoFetchMinutes,
      repoPath: repo.path,
      remoteUrl: this.state.remoteUrl,
      busy: this.state.busy,
      inFlightPath: this.autoFetchInFlight
    })
    if (skip !== null) return
    const path = repo.path
    this.autoFetchInFlight = path
    try {
      await call('fetch', path)
      if (this.state.selectedRepo?.path !== path) return
      await this.refresh()
      void this.refreshBranches()
      if (this.state.view === 'history' || this.state.view === 'outbox') void this.loadLog(false)
    } catch {
    } finally {
      if (this.autoFetchInFlight === path) this.autoFetchInFlight = null
    }
  }

  async checkoutBranch(name: string, fromRemote?: string): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null || this.refuseIfBusy()) return

    const strategy = this.state.settings?.checkoutStrategy ?? 'ask'
    const dirtyCount = this.state.status?.files.length ?? 0
    if (checkoutNeedsAsk(strategy, dirtyCount)) {
      this.update({
        checkoutStrategy: {
          name,
          ...(fromRemote !== undefined && fromRemote.length > 0
            ? { fromRemote }
            : {}),
          refused: false,
          fileCount: dirtyCount
        }
      })
      return
    }
    if (strategy === 'stash' && dirtyCount > 0) {
      try {
        await call('stashAll', repo.path, `Aspen: before switching to ${name}`)
      } catch (err) {
        this.toast('error', err instanceof Error ? err.message : String(err))
        return
      }
    }
    this.update({ busy: 'checkout' })
    try {
      await call('checkoutBranch', repo.path, name, fromRemote)
      this.update({ busy: null, pushNeedsPull: false })
      await this.refresh()
      await this.refreshBranches()
      void this.loadLog(false)
    } catch (err) {
      this.update({ busy: null })
      const message = err instanceof Error ? err.message : String(err)
      if (isLocalChangesRejection(message)) {
        this.update({
          checkoutStrategy: {
            name,
            ...(fromRemote !== undefined && fromRemote.length > 0
              ? { fromRemote }
              : {}),
            refused: true,
            fileCount: this.state.status?.files.length ?? 0
          }
        })
        return
      }
      this.toast('error', message)
    }
  }

  async checkoutCarryAndSwitch(): Promise<void> {
    const plan = this.state.checkoutStrategy
    const repo = this.state.selectedRepo
    if (plan === null || repo === null) return
    this.update({ checkoutStrategy: null, busy: 'checkout' })
    try {
      await call('checkoutBranch', repo.path, plan.name, plan.fromRemote)
      this.update({ busy: null, pushNeedsPull: false })
      this.toast('success', `Switched to ${plan.name} — local changes carried over.`)
      await this.refresh()
      await this.refreshBranches()
      void this.loadLog(false)
    } catch (err) {
      this.update({ busy: null })
      const message = err instanceof Error ? err.message : String(err)
      if (isLocalChangesRejection(message)) {
        this.update({
          checkoutStrategy: {
            name: plan.name,
            ...(plan.fromRemote !== undefined && plan.fromRemote.length > 0
              ? { fromRemote: plan.fromRemote }
              : {}),
            refused: true,
            fileCount: this.state.status?.files.length ?? 0
          }
        })
        return
      }
      this.toast('error', message)
    }
  }

  async checkoutStashAndSwitch(): Promise<void> {
    const plan = this.state.checkoutStrategy
    const repo = this.state.selectedRepo
    if (plan === null || repo === null || this.refuseIfBusy()) return
    this.update({ checkoutStrategy: null, busy: 'checkout' })
    try {
      let stashed = true
      try {
        await call('stashAll', repo.path, `Aspen: before switching to ${plan.name}`)
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        if (!/nothing to stash/i.test(message)) throw err
        stashed = false
      }
      await call('checkoutBranch', repo.path, plan.name, plan.fromRemote)
      this.update({ busy: null, pushNeedsPull: false })
      this.toast(
        'success',
        stashed
          ? `Local changes stashed; switched to ${plan.name}.`
          : `Switched to ${plan.name}.`
      )
      await this.refresh()
      await this.refreshBranches()
      void this.loadLog(false)
    } catch (err) {
      this.update({ busy: null })
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async checkoutDiscardAndSwitch(): Promise<void> {
    const plan = this.state.checkoutStrategy
    const repo = this.state.selectedRepo
    if (plan === null || repo === null || this.refuseIfBusy()) return
    this.update({ checkoutStrategy: null, busy: 'checkout' })
    try {
      await call('checkoutBranch', repo.path, plan.name, plan.fromRemote, true)
      this.update({ busy: null, pushNeedsPull: false })
      this.toast('success', `Switched to ${plan.name} — local changes discarded.`)
      await this.refresh()
      await this.refreshBranches()
      void this.loadLog(false)
    } catch (err) {
      this.update({ busy: null })
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  setCheckoutStrategy(
    plan: {
      name: string
      fromRemote?: string
      refused: boolean
      fileCount: number
    } | null
  ): void {
    this.update({ checkoutStrategy: plan })
  }

  async openIssueDetail(number: number): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.update({ issueDetail: null, issueDetailBusy: true })
    try {
      const detail = await call('getIssueDetail', repo.path, number)
      this.update({ issueDetail: detail, issueDetailBusy: false })
      void call('listMentionables', repo.path)
        .then(mentionables => this.update({ mentionables }))
        .catch(() => this.update({ mentionables: [] }))
    } catch (err) {
      this.update({ issueDetailBusy: false })
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  closeIssueDetail(): void {
    this.update({ issueDetail: null })
  }

  async postIssueComment(number: number, body: string): Promise<boolean> {
    const repo = this.state.selectedRepo
    if (repo === null || body.trim().length === 0) return false
    this.update({ issueDetailBusy: true })
    try {
      await call('postIssueComment', repo.path, number, body.trim())
      const detail = await call('getIssueDetail', repo.path, number)
      this.update({ issueDetail: detail, issueDetailBusy: false })
      this.toast('success', 'Comment posted.')
      return true
    } catch (err) {
      this.update({ issueDetailBusy: false })
      this.toast('error', err instanceof Error ? err.message : String(err))
      return false
    }
  }

  requestMergeBranch(name: string, fromRemote?: string): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const target = this.state.status?.branch ?? '(detached)'
    const source =
      fromRemote !== undefined && fromRemote.length > 0
        ? `${fromRemote}/${name}`
        : name
    this.update({
      confirm: {
        title: `Merge "${source}" into "${target}"?`,
        message:
          'Git fast-forwards when possible and creates a merge commit ' +
          'otherwise. If files conflict, the desk switches to conflict ' +
          'resolution so you can finish or abort the merge.',
        confirmLabel: 'Merge branch',
        onConfirm: () => {
          this.update({ confirm: null })
          void this.mergeBranch(name, fromRemote)
        }
      }
    })
  }

  async mergeBranch(name: string, fromRemote?: string): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null || this.refuseIfBusy()) return
    const target = this.state.status?.branch ?? '(detached)'
    const source =
      fromRemote !== undefined && fromRemote.length > 0
        ? `${fromRemote}/${name}`
        : name
    this.update({ busy: 'merge', mergeBranchOpen: false })
    try {
      const output = await call('mergeBranch', repo.path, name, fromRemote)
      this.update({ busy: null })
      if (/already up to date/i.test(output)) {
        this.toast('info', `Already up to date — "${target}" contains "${source}".`)
      } else {
        const lines = output
          .split('\n')
          .map(l => l.trim())
          .filter(l => l.length > 0)
        const summary = lines.length > 0 ? lines[lines.length - 1] : 'Done.'
        this.toast(
          'success',
          `Merged "${source}" into "${target}" — ${summary.slice(0, 140)}`
        )
      }
    } catch (err) {
      this.update({ busy: null })
      const message = err instanceof Error ? err.message : String(err)
      if (/CONFLICT/i.test(message)) {
        this.attentionCause = mergeAttentionCause(source, target)
      } else {
        this.toast('error', message)
      }
    }
    await this.refresh()
    if ((this.state.status?.conflictCount ?? 0) > 0 && this.state.status !== null) {
      this.maybeRaiseConflicts(this.state.status, true)
    } else {
      this.attentionCause = null
    }
    void this.refreshBranches()
    void this.refreshStashes()
    if (this.state.view === 'history' || this.state.view === 'outbox') void this.loadLog(false)
  }

  async createBranch(name: string, startPoint?: string): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null || this.refuseIfBusy()) return
    try {
      await call('createBranch', repo.path, name, startPoint)
      this.update({ showNewBranch: false, newBranchBase: null })
      await this.refresh()
      await this.refreshBranches()
      void this.loadLog(false)
      this.toast('success', `Switched to new branch ${name.trim()}`)
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  deleteBranch(name: string, force = false): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.update({
      confirm: {
        title: `Delete branch "${name}"?`,
        message: force
          ? 'This branch has commits that are not merged into the current branch. Deleting anyway discards them.'
          : `The local branch "${name}" will be deleted.`,
        confirmLabel: force ? 'Delete anyway' : 'Delete branch',
        tone: 'danger',
        onConfirm: async () => {
          this.update({ confirm: null })
          if (this.refuseIfBusy()) return
          this.update({ busy: 'delete-branch' })
          try {
            await call('deleteBranch', repo.path, name, force)
            this.update({ busy: null })
            await this.refreshBranches()
            this.toast('success', `Deleted ${name}`)
          } catch (err) {
            this.update({ busy: null })
            const message = err instanceof Error ? err.message : String(err)
            this.toast('error', message)
            if (/not fully merged/i.test(message)) {
              this.update({
                confirm: {
                  title: `Delete "${name}" anyway?`,
                  message:
                    'git reports this branch has commits that are not merged anywhere yet.\n\nDelete anyway and lose those commits?',
                  confirmLabel: 'Delete anyway',
                  tone: 'danger',
                  onConfirm: () => {
                    this.update({ confirm: null })
                    if (this.refuseIfBusy()) return
                    this.update({ busy: 'delete-branch' })
                    void call('deleteBranch', repo.path, name, true)
                      .then(() => this.refreshBranches())
                      .then(() => this.toast('success', `Deleted ${name}`))
                      .catch(e =>
                        this.toast('error', e instanceof Error ? e.message : String(e))
                      )
                      .finally(() => {
                        if (this.state.busy === 'delete-branch') this.update({ busy: null })
                      })
                  }
                }
              })
            }
          }
        }
      }
    })
  }

  deleteCurrentBranch(): void {
    const branch = this.state.status?.branch
    if (branch === undefined || branch.length === 0 || branch === '(detached)') {
      this.toast('error', 'There is no branch checked out to delete.')
      return
    }
    this.deleteBranch(branch)
  }

  async renameBranch(oldName: string, newName: string): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    try {
      await call('renameBranch', repo.path, oldName, newName)
      this.update({ renameBranchTarget: null })
      await this.refresh()
      await this.refreshBranches()
      this.toast('success', `Renamed ${oldName} to ${newName.trim()}`)
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async deleteRemoteBranch(remote: string, name: string): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.update({
      confirm: {
        title: `Delete ${remote}/${name}?`,
        message: `The branch will be deleted on ${remote}. Other people will lose it after their next fetch.`,
        confirmLabel: 'Delete on remote',
        tone: 'danger',
        onConfirm: async () => {
          this.update({ confirm: null })
          await this.guarded(
            async () => {
              await call('deleteRemoteBranch', repo.path, remote, name)
            },
            'delete-remote'
          )
          await this.refreshBranches()
        }
      }
    })
  }

  setNewBranchOpen(open: boolean): void {
    this.update({ showNewBranch: open, newBranchBase: open ? this.state.newBranchBase : null })
  }

  setRenameBranchTarget(name: string | null): void {
    this.update({ renameBranchTarget: name })
  }

  setMergeBranchOpen(open: boolean): void {
    this.update({ mergeBranchOpen: open })
  }

  async selectCommit(
    commit: CommitInfo,
    keepSelection?: ReadonlyArray<string>
  ): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.update({
      selectedCommit: commit,
      selectedCommits: keepSelection ?? [commit.sha],
      commitFiles: [],
      commitFilesLoading: true,
      commitFilesError: null,
      selectedCommitFilePath: null,
      selectedCommitFileDiff: null,
      selectedCommitFileError: null,
      selectedCommitFilePreview: null
    })
    try {
      const files = await call('getCommitFiles', repo.path, commit.sha)
      if (this.state.selectedCommit?.sha === commit.sha) {
        this.update({ commitFiles: files, commitFilesLoading: false })
      }
    } catch (err) {
      if (this.state.selectedCommit?.sha === commit.sha) {
        this.update({
          commitFilesLoading: false,
          commitFilesError: err instanceof Error ? err.message : String(err)
        })
      }
    }
  }

  async selectCommitFile(path: string): Promise<void> {
    const repo = this.state.selectedRepo
    const commit = this.state.selectedCommit
    if (repo === null || commit === null) return
    this.update({
      selectedCommitFilePath: path,
      selectedCommitFileDiff: '…',
      selectedCommitFileError: null,
      selectedCommitFilePreview: null
    })
    const preview: Promise<FilePreview | null> = call(
      'getPreview',
      repo.path,
      path,
      commit.sha
    ).catch(() => null)
    try {
      const diff = await call('getCommitFileDiff', repo.path, commit.sha, path)
      if (
        this.state.selectedCommitFilePath === path &&
        this.state.selectedCommit?.sha === commit.sha
      ) {
        this.update({ selectedCommitFileDiff: diff })
      }
    } catch (err) {
      if (
        this.state.selectedCommitFilePath === path &&
        this.state.selectedCommit?.sha === commit.sha
      ) {
        this.update({
          selectedCommitFileDiff: null,
          selectedCommitFileError: err instanceof Error ? err.message : String(err)
        })
      }
    }
    const previewResult = await preview
    if (
      this.state.selectedCommitFilePath === path &&
      this.state.selectedCommit?.sha === commit.sha
    ) {
      this.update({ selectedCommitFilePreview: previewResult })
    }
  }

  copySelectedCommitSha(): void {
    const commit = this.state.selectedCommit
    if (commit === null) {
      this.toast('error', 'Select a commit first.')
      return
    }
    void this.copyText(commit.sha, 'Commit SHA')
  }

  revertSelectedCommit(): void {
    const repo = this.state.selectedRepo
    const commit = this.state.selectedCommit
    if (repo === null || commit === null) {
      this.toast('error', 'Select a commit first.')
      return
    }
    this.update({
      confirm: {
        title: 'Revert this commit?',
        message: `A new commit will be created that undoes "${commit.summary.slice(0, 70)}".`,
        confirmLabel: 'Revert commit',
        onConfirm: async () => {
          this.update({ confirm: null })
          await this.runGit(async () => {
            await call('revertCommit', repo.path, commit.sha)
          }, 'revert')
          void this.loadLog(false)
          if (this.state.selectedCommit !== null) {
            void this.selectCommit({ ...commit })
          }
        }
      }
    })
  }

  cherryPickSelectedCommit(): void {
    const repo = this.state.selectedRepo
    const commit = this.state.selectedCommit
    if (repo === null || commit === null) {
      this.toast('error', 'Select a commit first.')
      return
    }
    const dirty = this.state.status?.files.length ?? 0
    if (dirty > 0) {
      this.toast(
        'error',
        'Commit or stash your local changes before cherry-picking another commit.'
      )
      return
    }
    this.update({
      confirm: {
        title: 'Cherry-pick this commit?',
        message: `"${commit.summary.slice(0, 70)}" will be applied to ${this.state.status?.branch ?? 'the current branch'}.`,
        confirmLabel: 'Cherry-pick',
        onConfirm: async () => {
          this.update({ confirm: null })
          await this.runGit(async () => {
            await call('cherryPickCommit', repo.path, commit.sha)
          }, 'cherry-pick')
          void this.loadLog(false)
        }
      }
    })
  }

  createBranchFromSelectedCommit(): void {
    const commit = this.state.selectedCommit
    if (commit === null) {
      this.toast('error', 'Select a commit first.')
      return
    }
    this.update({
      showNewBranch: true,
      newBranchBase: commit.sha
    })
  }

  stashAllChanges(): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const count = this.state.status?.files.length ?? 0
    if (count === 0) {
      this.toast('error', 'There is nothing to stash.')
      return
    }
    this.update({ showStash: true })
  }

  setStashOpen(open: boolean): void {
    this.update({ showStash: open })
  }

  async loadTags(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    try {
      this.update({ tags: await call('getTags', repo.path) })
    } catch {
      this.update({ tags: [] })
    }
  }

  openCreateTag(): void {
    const commit = this.state.selectedCommit
    if (commit === null) {
      this.toast('error', 'Select a commit in History first.')
      return
    }
    this.update({ createTagSha: commit.sha })
    void this.loadTags()
  }

  setCreateTagSha(sha: string | null): void {
    this.update({ createTagSha: sha })
  }

  async createTag(name: string): Promise<void> {
    const repo = this.state.selectedRepo
    const sha = this.state.createTagSha
    if (repo === null || sha === null) return
    const trimmed = name.trim()
    const ok = await this.runGit(async () => {
      await call('createTag', repo.path, trimmed, sha)
    }, 'tag')
    if (ok) {
      this.update({ createTagSha: null })
      this.toast('success', `Created tag "${trimmed}".`)
      void this.loadLog(false)
      void this.loadTags()
    }
  }

  openDeleteTag(): void {
    this.update({ deleteTagOpen: true })
    void this.loadTags().then(() => {
      if (this.state.tags.length === 0) {
        this.update({ deleteTagOpen: false })
        this.toast('info', 'This repository has no tags yet.')
      }
    })
  }

  setDeleteTagOpen(open: boolean): void {
    this.update({ deleteTagOpen: open })
  }

  async deleteTag(name: string): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const ok = await this.runGit(async () => {
      await call('deleteTag', repo.path, name)
    }, 'tag')
    if (ok) {
      this.update({ deleteTagOpen: false })
      this.toast('success', `Deleted tag "${name}".`)
      void this.loadLog(false)
      void this.loadTags()
    }
  }

  copyTags(commit: CommitInfo): void {
    if (commit.tags.length === 0) return
    void this.copyText(
      commit.tags.join(' '),
      commit.tags.length === 1 ? 'Tag' : 'Tags'
    )
  }

  openResetToCommit(): void {
    const commit = this.state.selectedCommit
    if (commit === null) {
      this.toast('error', 'Select a commit in History first.')
      return
    }
    this.update({ resetToCommitSha: commit.sha })
  }

  setResetToCommitSha(sha: string | null): void {
    this.update({ resetToCommitSha: sha })
  }

  async resetToCommit(mode: ResetMode): Promise<void> {
    const repo = this.state.selectedRepo
    const sha = this.state.resetToCommitSha
    if (repo === null || sha === null) return
    const ok = await this.runGit(async () => {
      await call('resetToCommit', repo.path, sha, mode)
    }, 'reset')
    if (ok) {
      this.update({ resetToCommitSha: null })
      this.toast('success', `Reset (${mode}) to ${sha.slice(0, 7)}.`)
      void this.loadLog(false)
    }
  }

  openCheckoutCommit(): void {
    const commit = this.state.selectedCommit
    if (commit === null) {
      this.toast('error', 'Select a commit in History first.')
      return
    }
    this.update({ checkoutCommitSha: commit.sha })
  }

  setCheckoutCommitSha(sha: string | null): void {
    this.update({ checkoutCommitSha: sha })
  }

  async checkoutCommit(
    sha: string,
    strategy: UncommittedChangesStrategy
  ): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const ok = await this.runGit(async () => {
      await call('checkoutCommit', repo.path, sha, strategy)
    }, 'checkout')
    if (ok) {
      this.update({ checkoutCommitSha: null })
      this.toast('success', `Checked out ${sha.slice(0, 7)} — detached HEAD.`)
      void this.refreshBranches()
      void this.loadLog(false)
    }
  }

  setSquashMergeOpen(open: boolean): void {
    this.update({ squashMergeOpen: open })
  }

  setRebaseOpen(open: boolean): void {
    this.update({ rebaseOpen: open })
  }

  async squashMerge(name: string, fromRemote?: string): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null || this.refuseIfBusy()) return
    const source = fromRemote !== undefined && fromRemote.length > 0
      ? `${fromRemote}/${name}`
      : name
    this.update({ squashMergeOpen: false, busy: 'squash-merge' })
    try {
      const output = await call('squashMergeBranch', repo.path, name, fromRemote)
      this.update({ busy: null })
      const lines = output
        .split('\n')
        .map(l => l.trim())
        .filter(l => l.length > 0)
      const summary = lines.length > 0 ? lines[lines.length - 1] : 'Done.'
      this.toast(
        'success',
        `Squash-merged "${source}" — the changes are staged, ready for one commit. ${summary.slice(0, 120)}`
      )
    } catch (err) {
      this.update({ busy: null })
      const message = err instanceof Error ? err.message : String(err)
      if (/CONFLICT/i.test(message)) {
        this.attentionCause = mergeAttentionCause(
          source,
          this.state.status?.branch ?? '(detached)'
        )
      } else {
        this.toast('error', message)
      }
    }
    await this.refresh()
    if ((this.state.status?.conflictCount ?? 0) > 0 && this.state.status !== null) {
      this.maybeRaiseConflicts(this.state.status, true)
    } else {
      this.attentionCause = null
    }
    void this.refreshBranches()
  }

  async rebaseOnto(name: string, fromRemote?: string): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null || this.refuseIfBusy()) return
    const source = fromRemote !== undefined && fromRemote.length > 0
      ? `${fromRemote}/${name}`
      : name
    this.update({ rebaseOpen: false, busy: 'rebase' })
    try {
      const output = await call('rebaseBranch', repo.path, name, fromRemote)
      this.update({ busy: null })
      const lines = output
        .split('\n')
        .map(l => l.trim())
        .filter(l => l.length > 0)
      const summary = lines.length > 0 ? lines[lines.length - 1] : 'Done.'
      this.toast('success', `Rebased onto "${source}" — ${summary.slice(0, 140)}`)
    } catch (err) {
      this.update({ busy: null })
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
    await this.refresh()
    void this.refreshBranches()
    void this.loadLog(false)
  }

  forcePush(): void {
    const repo = this.state.selectedRepo
    const branch = this.state.status?.branch
    if (repo === null || branch === undefined || branch.length === 0) return
    const run = async (): Promise<void> => {
      const ok = await this.runGit(async () => {
        await call('forcePush', repo.path)
      }, 'force-push')
      if (ok) this.toast('success', `Force-pushed "${branch}".`)
    }
    if (this.state.settings?.confirmForcePush === false) {
      void run()
      return
    }
    this.update({
      confirm: {
        title: `Force-push "${branch}"?`,
        message:
          'Aspen pushes with --force-with-lease: the remote branch is ' +
          'overwritten only if nobody else moved it since your last fetch. ' +
          'Use this after rewriting history (rebase, amend, undo).',
        confirmLabel: 'Force push',
        tone: 'danger',
        onConfirm: async () => {
          this.update({ confirm: null })
          await run()
        }
      }
    })
  }

  async updateFromDefaultBranch(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const ok = await this.runGit(async () => {
      await call('updateFromDefaultBranch', repo.path)
    }, 'update-default')
    if (ok) this.toast('success', 'Updated from the default branch.')
    void this.refreshBranches()
  }

  removeCurrentRepository(): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.update({
      confirm: {
        title: `Remove "${repo.name}" from Aspen?`,
        message:
          'The repository leaves the list but stays on disk. Open the ' +
          'repository manager when you want it moved to the trash instead.',
        confirmLabel: 'Remove from Aspen',
        tone: 'danger',
        onConfirm: async () => {
          this.update({ confirm: null })
          try {
            const result = await call('removeRepositories', [repo.id], false)
            const repositories = await call('listRepositories')
            this.update({ repositories })
            if (this.state.selectedRepo?.id === repo.id) {
              this.update({
                selectedRepo: null,
                status: null,
                statusError: null,
                commits: [],
                selectedCommit: null,
                stashApplyBlocked: null
              })
            }
            this.toast(
              'info',
              `Removed ${result.removed} repo${result.removed === 1 ? '' : 's'} from the list.`
            )
          } catch (err) {
            this.toast('error', err instanceof Error ? err.message : String(err))
          }
        }
      }
    })
  }

  async compareOnGitHub(): Promise<void> {
    const status = this.state.status
    if (status === null) return
    const upstream = status.upstream
    if (
      upstream === undefined ||
      upstream.length === 0 ||
      status.upstreamGone === true
    ) {
      this.toast(
        'error',
        'Push the branch first — there is no upstream to compare against.'
      )
      return
    }
    const slash = upstream.indexOf('/')
    const base = slash === -1 ? upstream : upstream.slice(slash + 1)
    await this.viewOnGitHub({ kind: 'compare', branch: status.branch, base })
  }

  setWorktreesOpen(open: boolean): void {
    this.update({ worktreesOpen: open })
  }

  async openWorktrees(): Promise<void> {
    this.update({ worktreesOpen: true })
    await this.loadWorktrees()
  }

  async loadWorktrees(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    try {
      this.update({ worktrees: await call('listWorktrees', repo.path) })
    } catch {
      this.update({ worktrees: [] })
    }
  }

  async createWorktree(
    path: string,
    branch: string,
    newBranch: string
  ): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const ok = await this.runGit(async () => {
      await call(
        'createWorktree',
        repo.path,
        path,
        branch.trim().length > 0 ? branch.trim() : undefined,
        newBranch.trim().length > 0 ? newBranch.trim() : undefined
      )
    }, 'worktree')
    if (ok) {
      this.toast('success', `Created worktree at ${path}.`)
      await this.loadWorktrees()
      try {
        const repositories = await call('listRepositories')
        if (!repositories.some(r => r.path === path)) {
          await call('addRepository', path)
          this.update({ repositories: await call('listRepositories') })
        }
      } catch {

      }
    }
  }

  deleteWorktree(path: string): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.update({
      confirm: {
        title: 'Remove this worktree?',
        message: `The worktree folder ${path} is removed from disk. Its branch stays in the repository.`,
        confirmLabel: 'Remove worktree',
        tone: 'danger',
        onConfirm: async () => {
          this.update({ confirm: null })
          const ok = await this.runGit(async () => {
            await call('deleteWorktree', repo.path, path, true)
          }, 'worktree')
          if (ok) {
            await this.loadWorktrees()
            this.toast('success', 'Removed the worktree.')
          }
        }
      }
    })
  }

  async moveWorktree(path: string): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const dir = await call('selectDirectory')
    if (dir === null) return
    const ok = await this.runGit(async () => {
      await call('moveWorktree', repo.path, path, dir)
    }, 'worktree')
    if (ok) {
      await this.loadWorktrees()
      this.toast('success', `Moved the worktree to ${dir}.`)
    }
  }

  async openWorktreeInAspen(path: string): Promise<void> {
    let repositories = this.state.repositories
    if (!repositories.some(r => r.path === path)) {
      try {
        await call('addRepository', path)
        repositories = await call('listRepositories')
        this.update({ repositories })
      } catch (err) {
        this.toast('error', err instanceof Error ? err.message : String(err))
        return
      }
    }
    const repo = repositories.find(r => r.path === path)
    if (repo !== undefined) {
      this.setWorktreesOpen(false)
      await this.selectRepo(repo)
    }
  }

  openCompare(): void {
    this.update({ compareOpen: true, compareBase: null, compareResult: null })
  }

  setCompareOpen(open: boolean): void {
    this.update({
      compareOpen: open,
      ...(open ? {} : { compareBase: null, compareResult: null })
    })
  }

  async compareTo(ref: string): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.update({ compareBase: ref, compareResult: null, compareLoading: true })
    try {
      const result = await call('compareBranches', repo.path, ref)
      if (this.state.compareBase === ref) {
        this.update({ compareResult: result, compareLoading: false })
      }
    } catch (err) {
      if (this.state.compareBase === ref) {
        this.update({ compareLoading: false })
      }
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async refreshPullRequests(silent = false): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.update({ pullRequestsLoading: true })
    try {
      this.update({
        pullRequests: await call('listPullRequests', repo.path),
        pullRequestsLoading: false
      })
    } catch (err) {
      this.update({ pullRequestsLoading: false })
      if (!silent) {
        this.toast('error', err instanceof Error ? err.message : String(err))
      }
    }
  }

  async openPullRequests(): Promise<void> {
    this.update({ pullRequestsOpen: true })
    await this.refreshPullRequests()
  }

  setPullRequestsOpen(open: boolean): void {
    this.update({ pullRequestsOpen: open })
  }

  async checkoutPullRequest(pr: PullRequestInfo): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null || this.refuseIfBusy()) return
    this.update({ pullRequestsOpen: false, busy: 'pr-checkout' })
    try {
      const result = await call('checkoutPullRequest', repo.path, pr)
      this.update({ busy: null })
      this.toast('success', `Checked out #${result.number} — ${result.branch}`)
    } catch (err) {
      this.update({ busy: null })
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
    await this.refresh()
    void this.refreshBranches()
    void this.loadLog(false)
  }

  async refreshIssues(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.update({ issuesLoading: true })
    try {
      this.update({
        issues: await call('listIssues', repo.path),
        issuesLoading: false
      })
    } catch (err) {
      this.update({ issuesLoading: false })
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async openIssues(): Promise<void> {
    this.update({ issuesOpen: true })
    await this.refreshIssues()
  }

  setIssuesOpen(open: boolean): void {
    this.update({ issuesOpen: open })
  }

  async refreshSecretAlerts(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.update({ secretAlertsLoading: true })
    try {
      this.update({
        secretAlerts: await call('listSecretAlerts', repo.path),
        secretAlertsLoading: false
      })
    } catch (err) {
      this.update({ secretAlertsLoading: false, secretAlerts: [] })
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async openSecretAlerts(): Promise<void> {
    this.update({ secretAlertsOpen: true })
    await this.refreshSecretAlerts()
  }

  setSecretAlertsOpen(open: boolean): void {
    this.update({ secretAlertsOpen: open })
  }

  async loadChecks(sha: string): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.update({
      checksOpen: true,
      checksSha: sha,
      checksLoading: true,
      checks: []
    })
    try {
      this.update({
        checks: await call('getCheckRuns', repo.path, sha),
        checksLoading: false
      })
    } catch (err) {
      this.update({ checksLoading: false })
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  setChecksOpen(open: boolean): void {
    this.update({ checksOpen: open })
  }

  setQueueWidth(value: number | null): void {
    const next = this.clampPaneWidth('queue', value)
    this.update({ queueWidth: next })
    writeStoredWidth(QUEUE_KEY, next)
  }

  setTrayWidth(value: number | null): void {
    const next = this.clampPaneWidth('tray', value)
    this.update({ trayWidth: next })
    writeStoredWidth(TRAY_KEY, next)
  }

  setTerminalHeight(value: number | null): void {
    const next = this.clampPaneWidth('terminal', value)
    this.update({ terminalHeight: next })
    writeStoredWidth(PANE_TERMINAL_KEY, next)
  }

  private clampPaneWidth(
    pane: ResizablePane,
    value: number | null
  ): number | null {
    if (value === null) return null
    const range = rangeFor(pane)
    const bounded = (v: number): number =>
      Math.min(range.max, Math.max(range.min, v))
    if (pane === 'terminal') {
      const chrome = 170 
      const workMin = 160 
      return bounded(Math.min(value, window.innerHeight - chrome - workMin))
    }
    if (window.innerWidth <= 980) return value 
    const other =
      pane === 'queue'
        ? (this.state.trayWidth ?? TRAY_RANGE.def)
        : (this.state.queueWidth ?? QUEUE_RANGE.def)
    const resizers = 12 
    const mainMin = 280
    return bounded(Math.min(value, window.innerWidth - other - resizers - mainMin))
  }

  private clampAllPanes(): void {
    const queueWidth = this.clampPaneWidth('queue', this.state.queueWidth)
    const trayWidth = this.clampPaneWidth('tray', this.state.trayWidth)
    const terminalHeight = this.clampPaneWidth('terminal', this.state.terminalHeight)
    if (
      queueWidth === this.state.queueWidth &&
      trayWidth === this.state.trayWidth &&
      terminalHeight === this.state.terminalHeight
    ) {
      return
    }
    this.update({ queueWidth, trayWidth, terminalHeight })
  }

  setActiveResizable(pane: ResizablePane | null): void {
    this.update({ activeResizable: pane })
  }

  adjustActiveResizable(delta: number): void {
    const pane = this.state.activeResizable ?? 'queue'
    const range = rangeFor(pane)
    const current =
      pane === 'queue'
        ? this.state.queueWidth
        : pane === 'tray'
          ? this.state.trayWidth
          : this.state.terminalHeight
    const next = adjustWidth(current, delta, range)
    if (pane === 'queue') this.setQueueWidth(next)
    else if (pane === 'tray') this.setTrayWidth(next)
    else this.setTerminalHeight(next)
  }

  async refreshHeadChecks(): Promise<void> {
    const repo = this.state.selectedRepo
    const head = this.state.status?.oid
    if (repo === null || head === undefined || head.length === 0) {
      this.update({ headChecks: null })
      return
    }
    try {
      const runs = await call('getCheckRuns', repo.path, head)
      if (this.state.selectedRepo?.path !== repo.path) return
      this.update({ headChecks: runs })
    } catch {
      this.update({ headChecks: null })
    }
  }

  closeSecretScanPush(): void {
    this.update({ secretScanPush: null })
  }

  async stageSelectedLines(patch: string): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null || this.refuseIfBusy()) return
    this.update({ busy: 'stage-selection' })
    try {
      await call('applySelectionPatch', repo.path, patch)
      this.update({ busy: null })
      this.toast('success', 'Selected lines staged.')
      await this.refresh()
    } catch (err) {
      this.update({ busy: null })
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  private chatContext(): RepoChatContext | null {
    const repo = this.state.selectedRepo
    const status = this.state.status
    if (repo === null || status === null) return null
    return {
      name: repo.name,
      branch: status.branch,
      ahead: status.ahead,
      behind: status.behind,
      conflictCount: status.conflictCount,
      changedFileCount: status.files.length,
      head: status.oid
    }
  }

  async chatSend(text: string): Promise<void> {
    const trimmed = text.trim()
    if (trimmed.length === 0 || this.state.chatBusy) return
    const epoch = this.chatEpoch
    const repoPath = this.state.selectedRepo?.path ?? null
    const history: ChatMessage[] = [
      ...this.state.chatMessages,
      { role: 'user', content: trimmed }
    ]
    this.update({ chatMessages: history, chatBusy: true })
    try {
      const reply = await call('chatCompletion', [
        { role: 'system', content: buildChatSystemPrompt(this.chatContext()) },
        ...trimChatHistory(history, 20)
      ])
      if (epoch !== this.chatEpoch || this.state.selectedRepo?.path !== repoPath) return
      this.update({
        chatMessages: [...this.state.chatMessages, { role: 'assistant', content: reply }],
        chatBusy: false
      })
    } catch (err) {
      if (epoch !== this.chatEpoch) return
      this.update({ chatBusy: false })
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  clearChat(): void {
    this.chatEpoch += 1
    this.update({ chatMessages: [], chatBusy: false })
  }

  async previewPullRequest(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.openCompare()
    try {
      const base = await call('getDefaultBranch', repo.path)
      if (base === null) {
        this.toast(
          'error',
          'This repository has no default branch to compare against yet.'
        )
        return
      }
      await this.compareTo(base)
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async viewOrCreatePullRequest(): Promise<void> {
    const repo = this.state.selectedRepo
    const branch = this.state.status?.branch
    if (
      repo === null ||
      branch === undefined ||
      branch.length === 0 ||
      branch === '(detached)'
    ) {
      this.toast(
        'error',
        'There is no branch checked out to open a pull request for.'
      )
      return
    }
    await this.refreshPullRequests(true)
    const pr = this.state.pullRequests.find(p => p.headRef === branch)
    if (pr !== undefined) {
      await call('openExternal', pr.htmlUrl)
      return
    }
    await call('createPullRequest', repo.path)
  }

  pushBranch(name: string): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const branch = this.state.branches.find(b => b.name === name)
    const ahead = branch?.ahead ?? 0
    const hasUpstream =
      branch?.upstream !== undefined && branch.upstream.length > 0
    this.update({
      confirm: {
        title: hasUpstream
          ? `Push ${ahead} commit${ahead === 1 ? '' : 's'} to ${name}?`
          : `Publish ${name} to origin?`,
        message: hasUpstream
          ? `origin/${name} receives the branch's ${ahead} commit${ahead === 1 ? '' : 's'}.`
          : `The branch ${name} is published to origin and starts tracking it.`,
        confirmLabel: hasUpstream ? 'Push' : 'Publish',
        onConfirm: async () => {
          this.update({ confirm: null })
          const ok = await this.runGit(async () => {
            await call('pushBranch', repo.path, name)
          }, 'push-branch')
          if (ok) {
            this.toast(
              'success',
              hasUpstream
                ? `Pushed ${name}.`
                : `Published ${name} to origin.`
            )
            void this.refreshBranches()
          }
        }
      }
    })
  }

  async refreshRulesets(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.update({ rulesetsLoading: true })
    try {
      this.update({
        rulesets: await call('listRulesets', repo.path),
        rulesetsLoading: false
      })
    } catch (err) {
      this.update({ rulesetsLoading: false })
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async openRepoRules(): Promise<void> {
    this.update({ rulesetsOpen: true })
    await this.refreshRulesets()
  }

  setRulesetsOpen(open: boolean): void {
    this.update({ rulesetsOpen: open })
  }

  setCoAuthorsOpen(open: boolean): void {
    this.update({ coAuthorsOpen: open })
  }

  addCoAuthor(name: string, email: string): void {
    const trimmedName = name.trim()
    const trimmedEmail = email.trim()
    if (trimmedName.length === 0 || trimmedEmail.length === 0) {
      this.toast('error', 'A co-author needs both a name and an email.')
      return
    }
    const exists = this.state.coAuthors.some(
      a =>
        a.name.toLowerCase() === trimmedName.toLowerCase() &&
        a.email.toLowerCase() === trimmedEmail.toLowerCase()
    )
    if (exists) return
    this.update({
      coAuthors: [
        ...this.state.coAuthors,
        { name: trimmedName, email: trimmedEmail }
      ]
    })
  }

  removeCoAuthor(index: number): void {
    this.update({
      coAuthors: this.state.coAuthors.filter((_, i) => i !== index)
    })
  }

  focusCommitMessage(): void {
    this.update({ summaryFocusSignal: this.state.summaryFocusSignal + 1 })
  }

  selectedShasInHistoryOrder(): ReadonlyArray<string> {
    const selected = new Set(this.state.selectedCommits)
    return this.state.commits
      .filter(c => selected.has(c.sha))
      .map(c => c.sha)
  }

  toggleCommitSelection(commit: CommitInfo): void {
    const current = this.state.selectedCommits
    const removing = current.includes(commit.sha)
    const next = removing
      ? current.filter(sha => sha !== commit.sha)
      : [...current, commit.sha]
    if (!removing) {
      void this.selectCommit(commit, next)
      return
    }
    if (this.state.selectedCommit?.sha !== commit.sha) {
      this.update({ selectedCommits: next })
      return
    }
    const fallbackSha = next[next.length - 1]
    const fallback =
      fallbackSha === undefined
        ? null
        : (this.state.commits.find(c => c.sha === fallbackSha) ?? null)
    if (fallback === null) {
      this.update({
        selectedCommits: next,
        selectedCommit: null,
        commitFiles: [],
        commitFilesLoading: false,
        commitFilesError: null,
        selectedCommitFilePath: null,
        selectedCommitFileDiff: null,
        selectedCommitFileError: null,
        selectedCommitFilePreview: null
      })
      return
    }
    void this.selectCommit(fallback, next)
  }

  cherryPickSelectedCommits(): void {
    const repo = this.state.selectedRepo
    const commit = this.state.selectedCommit
    if (repo === null || commit === null) {
      this.toast('error', 'Select a commit first.')
      return
    }
    const shas = this.selectedShasInHistoryOrder()
    if (shas.length === 0) {
      this.toast('error', 'Select a commit first.')
      return
    }
    const dirty = this.state.status?.files.length ?? 0
    if (dirty > 0) {
      this.toast(
        'error',
        'Commit or stash your local changes before cherry-picking commits.'
      )
      return
    }
    const plural = shas.length > 1
    this.update({
      confirm: {
        title: plural
          ? `Cherry-pick ${shas.length} commits?`
          : 'Cherry-pick this commit?',
        message: plural
          ? `${shas.length} selected commits will be applied to ${this.state.status?.branch ?? 'the current branch'}, oldest first.`
          : `"${commit.summary.slice(0, 70)}" will be applied to ${this.state.status?.branch ?? 'the current branch'}.`,
        confirmLabel: 'Cherry-pick',
        onConfirm: async () => {
          this.update({ confirm: null })
          const ok = await this.runGit(async () => {
            if (plural) {
              await call('cherryPickCommits', repo.path, shas)
            } else {
              await call('cherryPickCommit', repo.path, commit.sha)
            }
          }, 'cherry-pick')
          if (ok) void this.loadLog(false)
        }
      }
    })
  }

  openSquashCommits(): void {
    const shas = this.selectedShasInHistoryOrder()
    if (shas.length < 2) {
      this.toast(
        'error',
        'Ctrl+click at least two commits in History to squash them.'
      )
      return
    }
    this.update({ squashShas: shas, squashCommitsOpen: true })
  }

  setSquashCommitsOpen(open: boolean): void {
    this.update({ squashCommitsOpen: open })
  }

  async squashSelectedCommits(ontoSha: string, message: string): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const toSquash = this.state.squashShas.filter(sha => sha !== ontoSha)
    if (toSquash.length === 0) {
      this.toast('error', 'Pick a commit to squash onto.')
      return
    }
    const ok = await this.runGit(async () => {
      await call('squashCommits', repo.path, toSquash, ontoSha, message)
    }, 'squash')
    if (ok) {
      this.update({ squashCommitsOpen: false, squashShas: [] })
      this.toast('success', 'Squashed the selected commits.')
      void this.loadLog(false)
    }
  }

  openReorderCommits(): void {
    const shas = this.selectedShasInHistoryOrder()
    if (shas.length === 0) {
      this.toast('error', 'Select a commit in History first.')
      return
    }
    this.update({ reorderShas: shas, reorderCommitsOpen: true })
  }

  setReorderCommitsOpen(open: boolean): void {
    this.update({ reorderCommitsOpen: open })
  }

  async reorderSelectedCommits(beforeCommitSha: string | null): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const ok = await this.runGit(async () => {
      await call(
        'reorderCommits',
        repo.path,
        this.state.reorderShas,
        beforeCommitSha
      )
    }, 'reorder')
    if (ok) {
      this.update({ reorderCommitsOpen: false, reorderShas: [] })
      this.toast(
        'success',
        beforeCommitSha === null
          ? 'Moved the selected commits to the end of the history.'
          : 'Moved the selected commits.'
      )
      void this.loadLog(false)
    }
  }

  async stashWithMessage(
    title: string,
    description: string
  ): Promise<boolean> {
    const repo = this.state.selectedRepo
    if (repo === null) return false
    const subject = title.trim()
    const body = description.trim()
    const message =
      subject.length === 0
        ? undefined
        : body.length === 0
          ? subject
          : `${subject}\n\n${body}`
    const ok = await this.runGit(async () => {
      await call('stashAll', repo.path, message)
    }, 'stash')
    if (ok) {
      await this.refreshStashes()
      this.update({
        showStash: false,
        view: 'stash',
        selectedStashIndex: 0,

        stashDiff: null,
        stashDiffError: null,
        stashDiffIndex: null
      })
    }
    return ok
  }

  async generateStashDraft(): Promise<GeneratedCommitMessage | null> {
    const repo = this.state.selectedRepo
    if (repo === null) return null
    const settings = this.state.settings
    if (aiLooksUnconfigured(settings)) {
      if (settings?.hintsEnabled === true) {
        this.update({ showSettings: true, settingsAiNote: true })
      } else {
        this.toast(
          'error',
          'The AI agent has no endpoint configured — set one in Preferences first.'
        )
      }
      return null
    }
    const scope = (this.state.status?.files ?? []).map(f => f.path)
    if (scope.length === 0) {
      this.toast('error', 'There is nothing to describe.')
      return null
    }
    this.update({ aiBusy: true })
    try {
      return await call('generateCommitMessage', repo.path, scope)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (message !== 'cancelled') this.toast('error', message)
      return null
    } finally {
      this.update({ aiBusy: false })
    }
  }

  async summarizeStash(entry: StashEntry): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null || this.state.busy !== null) return
    const settings = this.state.settings
    if (aiLooksUnconfigured(settings)) {
      if (settings?.hintsEnabled === true) {
        this.update({ showSettings: true, settingsAiNote: true })
      } else {
        this.toast(
          'error',
          'The AI agent has no endpoint configured — set one in Preferences first.'
        )
      }
      return
    }
    this.update({ aiBusy: true })
    let result: GeneratedCommitMessage
    try {
      result = await call('summarizeStash', repo.path, entry.index)
    } catch (err) {
      this.update({ aiBusy: false })
      const message = err instanceof Error ? err.message : String(err)
      if (message !== 'cancelled') this.toast('error', message)
      return
    }
    this.update({ aiBusy: false })
    this.update({
      confirm: {
        title: 'Replace this stash message?',
        message: `${result.title}${
          result.description.length > 0 ? `\n\n${result.description}` : ''
        }`,
        confirmLabel: 'Replace message',
        onConfirm: () => {
          this.update({ confirm: null })
          void this.runGit(async () => {
            await call(
              'setStashMessage',
              repo.path,
              entry.index,
              result.title,
              result.description,
              entry.branch
            )
          }, 'stash-set-message').then(ok => {
            if (ok) void this.refreshStashes()
          })
        }
      }
    })
  }

  restoreStash(entry: StashEntry, pop: boolean): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const dirty = this.state.status?.files.length ?? 0
    if (dirty > 0 && !pop) {
      this.toast(
        'error',
        'Commit or discard your local changes before restoring a stash.'
      )
      return
    }
    const verb: 'apply' | 'pop' = pop ? 'pop' : 'apply'
    const outcome: { failure: StashApplyFailure | null } = { failure: null }
    void this.runGit(async () => {
      const result = await call(
        pop ? 'popStash' : 'applyStash',
        repo.path,
        entry.index
      )
      if (!result.applied) outcome.failure = result.failure
    }, pop ? 'stash-pop' : 'stash-apply').then(ok => {
      if (!ok) return
      this.invalidateStashDiffCache()
      void this.refreshStashes()
      this.raiseStashOutcome(
        repo.path,
        verb,
        entry.index,
        entry.label,
        outcome.failure
      )
    })
  }

  private invalidateStashDiffCache(): void {
    this.update({
      stashDiff: null,
      stashDiffError: null,
      stashDiffIndex: null
    })
  }

  private raiseStashOutcome(
    repoPath: string,
    verb: 'apply' | 'pop',
    index: number,
    label: string,
    failure: StashApplyFailure | null
  ): void {
    if (failure === null) return
    if (failure.kind === 'merge-conflict') {
      const status = this.state.status
      if (status !== null && status.conflictCount > 0) {
        this.maybeRaiseConflicts(status, true)
      } else {
        // Status refresh may have failed (transient index.lock, repo moved),
        // leaving status null or conflictCount 0 even though git left the
        // tree conflicted. Fall through to a toast so the user gets
        // feedback instead of a silent return.
        this.toast('error', failure.message)
      }
      return
    }
    this.update({
      stashApplyBlocked: { repoPath, verb, index, label, failure }
    })
  }

  setStashApplyBlocked(plan: StashApplyBlockedPlan | null): void {
    this.update({ stashApplyBlocked: plan })
  }

  viewBlockedStashChanges(): void {
    const plan = this.state.stashApplyBlocked
    if (plan === null) return
    this.selectStash(plan.index)
    this.update({ stashApplyBlocked: null })
    this.setView('stash')
  }

  async resolveStashBlocked(
    strategy: 'without-index' | 'set-aside' | 'discard-local' | 'retry'
  ): Promise<void> {
    const plan = this.state.stashApplyBlocked
    const repo = this.state.selectedRepo
    if (plan === null || repo === null || repo.path !== plan.repoPath || this.refuseIfBusy()) return
    this.update({ busy: 'stash-resolve' })
    const outcome: { failure: StashApplyFailure | null; moved: string[] } = {
      failure: null,
      moved: []
    }
    try {
      if (strategy === 'set-aside') {
        outcome.moved = await call(
          'stashSetAsideCollisions',
          repo.path,
          plan.failure.paths
        )
      } else if (strategy === 'discard-local') {
        await call('stashDiscardCollisions', repo.path, plan.failure.paths)
      }
      const result = await call(
        plan.verb === 'pop' ? 'popStash' : 'applyStash',
        repo.path,
        plan.index,
        strategy !== 'without-index'
      )
      if (!result.applied) outcome.failure = result.failure
      this.update({ busy: null })
      this.invalidateStashDiffCache()
      await this.refresh()
      await this.refreshStashes()
      if (outcome.failure === null) {
        this.update({ stashApplyBlocked: null })
        const movedNote =
          outcome.moved.length > 0
            ? ` Local copies moved to ${outcome.moved.join(', ')}.`
            : ''
        this.toast(
          'success',
          plan.verb === 'pop'
            ? `Stash restored and removed from the stash list.${movedNote}`
            : `Stash changes restored.${movedNote}`
        )
        return
      }
      this.update({ stashApplyBlocked: null })
      this.raiseStashOutcome(
        repo.path,
        plan.verb,
        plan.index,
        plan.label,
        outcome.failure
      )
    } catch (err) {
      this.update({ busy: null })
      await this.refresh()
      const message = err instanceof Error ? err.message : String(err)
      const status = this.state.status
      if (
        status !== null &&
        status.conflictCount > 0 &&
        /conflict/i.test(message)
      ) {
        this.update({ stashApplyBlocked: null })
        this.maybeRaiseConflicts(status, true)
      } else {
        this.toast('error', message)
      }
    }
  }

  dropStash(entry: StashEntry): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.update({
      confirm: {
        title: 'Drop this stash?',
        message: `"${entry.message}" will be deleted permanently.`,
        confirmLabel: 'Drop stash',
        tone: 'danger',
        onConfirm: () => {
          this.update({ confirm: null })
          void this.runGit(async () => {
            await call('dropStash', repo.path, entry.index)
          }, 'stash-drop').then(() => {

            this.invalidateStashDiffCache()
            void this.refreshStashes()
          })
        }
      }
    })
  }

  setSettingsOpen(open: boolean): void {
    this.update({
      showSettings: open,
      ...(open ? {} : { settingsAiNote: false })
    })
  }

  setCloneOpen(open: boolean): void {
    this.update({ showClone: open })
  }

  setRepoManagerOpen(open: boolean): void {
    this.update({ showRepoManager: open })
  }

  setAboutOpen(open: boolean): void {
    this.update({ showAbout: open })
  }

  private lastUpdatePhase: UpdateState['phase'] | null = null

  private applyUpdatePush(state: UpdateState): void {
    const repeated = this.lastUpdatePhase === state.phase
    this.lastUpdatePhase = state.phase
    this.update({ update: state })
    if (repeated) return
    if (state.phase === 'ready') {
      this.update({
        confirm: {
          title: 'Restart to update',
          message: `Aspen ${state.version ?? 'x'} is downloaded. Restart now to install it?`,
          confirmLabel: 'Restart now',
          altLabel: 'Later',
          onConfirm: () => {
            this.dismissConfirm()
            void this.applyDownloadedUpdate()
          }
        }
      })
    } else if (state.phase === 'available') {
      if (state.canInstall && state.authenticated === true) {
        this.promptAvailableUpdate(state)
      } else {
        this.raiseAttention(
          updateAvailableAttention(state.version ?? null, () => {
            void call('openExternal', state.releaseUrl)
          })
        )
      }
    }
  }

  private promptAvailableUpdate(state: UpdateState): void {
    this.update({
      confirm: {
        title: 'Update available',
        message: `Aspen ${state.version ?? 'a newer version'} is available. Download and install it?`,
        confirmLabel: 'Download update',
        altLabel: 'View releases',
        onConfirm: () => {
          this.dismissConfirm()
          void this.downloadAvailableUpdate()
        },
        onAlt: () => {
          this.dismissConfirm()
          void call('openExternal', state.releaseUrl)
        }
      }
    })
  }

  async downloadAvailableUpdate(): Promise<void> {
    try {
      await call('downloadUpdate')
    } catch (err) {
      this.toast(
        'error',
        err instanceof Error ? err.message : String(err),
        [
          {
            label: 'Open releases',
            onClick: () => {
              void call('openExternal', RELEASES_URL)
            }
          }
        ]
      )
    }
  }

  async checkForUpdatesNow(): Promise<void> {
    const ready = this.state.update
    if (ready !== null && ready.phase === 'ready') {
      this.update({
        confirm: {
          title: 'Restart to update',
          message: `Aspen ${ready.version ?? 'x'} is downloaded. Restart now to install it?`,
          confirmLabel: 'Restart now',
          onConfirm: () => {
            this.dismissConfirm()
            void this.applyDownloadedUpdate()
          }
        }
      })
      return
    }
    try {
      const res = await call('checkForUpdates')
      if (res.status === 'up-to-date') {
        this.toast('info', `Aspen ${res.currentVersion} is the newest release.`)
      } else if (res.status === 'error') {
        this.toast('error', res.error ?? 'The update check failed.', [
          {
            label: 'Open releases',
            onClick: () => {
              void call('openExternal', RELEASES_URL)
            }
          }
        ])
      }
      if (res.status === 'available') {
        const pushed = this.state.update
        if (pushed !== null && pushed.phase === 'available') {
          if (pushed.canInstall && pushed.authenticated === true) this.promptAvailableUpdate(pushed)
        }
      }
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  private async applyDownloadedUpdate(): Promise<void> {
    try {
      await call('quitAndInstallUpdate')
    } catch (err) {
      const url = this.state.update?.releaseUrl ?? RELEASES_URL
      this.toast(
        'error',
        err instanceof Error ? err.message : String(err),
        [
          {
            label: 'Open releases',
            onClick: () => {
              void call('openExternal', url)
            }
          }
        ]
      )
    }
  }

  dismissConfirm(): void {
    this.update({ confirm: null })
  }

  raiseAttention(request: AttentionRequest): void {
    const current = this.state.attention
    if (
      request.kind === 'notice' &&
      current !== null &&
      current.kind === 'conflicts'
    ) {
      this.toast('info', request.message)
      return
    }
    this.update({ attention: request })
  }

  dismissAttention(): void {
    const current = this.state.attention
    if (current !== null && current.kind === 'conflicts' && this.state.status !== null) {
      this.attentionDismissedSig = conflictSignature(conflictedPaths(this.state.status))
    }
    this.attentionCause = null
    this.update({ attention: null })
  }

  clearAttentionIf(id: AttentionNoticeId): void {
    const current = this.state.attention
    if (current !== null && current.kind === 'notice' && current.id === id) {
      this.update({ attention: null })
    }
  }

  private lastAutoConflictBatchSig: string | null = null

  private maybeRaiseConflicts(status: RepositoryStatus, force: boolean): void {
    if (status.conflictCount === 0) {
      this.attentionCause = null
      this.lastAutoConflictBatchSig = null
      return
    }

    if (
      this.state.settings?.alwaysUseAiForConflicts === true &&
      this.state.aiBatch === null &&
      this.state.aiMerge === null &&
      this.state.busy === null
    ) {
      const sig = `${this.state.selectedRepo?.path ?? ''}|${conflictSignature(
        conflictedPaths(status)
      )}`
      if (sig !== this.lastAutoConflictBatchSig) {
        this.lastAutoConflictBatchSig = sig
        this.resolveAllConflictsWithAi()
      }
    }
    if (this.state.attention?.kind === 'conflicts') {
      this.attentionCause = null
      return
    }
    const sig = conflictSignature(conflictedPaths(status))
    if (!force && sig === this.attentionDismissedSig) {
      return
    }
    const cause = this.attentionCause
    this.attentionCause = null
    this.attentionDismissedSig = null
    this.update({ attention: conflictsAttention(status, cause ?? undefined) })
  }

  async saveSettings(patch: SettingsPatch): Promise<PublicSettings | null> {
    try {
      const prev = this.state.settings
      const settings = await call('saveSettings', patch)
      this.update({ settings })
      this.restartAutoFetchTimer()
      this.applyTheme(settings.theme)

      if (
        patch.useGitCredentialManager !== undefined &&
        prev !== null &&
        patch.useGitCredentialManager !== prev.useGitCredentialManager
      ) {
        await call(
          'setGlobalGitConfig',
          'credential.helper',
          patch.useGitCredentialManager ? 'manager' : null
        ).catch(() => undefined)
      }
      if (
        patch.useSystemOpenSsh !== undefined &&
        prev !== null &&
        patch.useSystemOpenSsh !== prev.useSystemOpenSsh
      ) {
        await call(
          'setGlobalGitConfig',
          'core.sshCommand',
          patch.useSystemOpenSsh ? 'ssh' : null
        ).catch(() => undefined)
      }
      this.toast('success', 'Settings saved.')
      return settings
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
      return null
    }
  }

  async testAiConnection(config?: {
    baseUrl: string
    model: string
    apiKey?: string
  }): Promise<{ ok: boolean; message: string }> {
    try {
      return await call('testAiConnection', config)
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : String(err)
      }
    }
  }

  async saveIdentity(name: string, email: string): Promise<boolean> {
    const repo = this.state.selectedRepo
    if (repo === null) return false
    try {
      await call('setConfigInfo', repo.path, name, email)
      await this.refreshIdentity()
      this.toast('success', 'Author identity saved for this repository.')
      return true
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
      return false
    }
  }

  private refuseIfBusy(): boolean {
    if (this.state.busy === null) return false
    this.toast('info', 'Wait for the current Git command to finish.')
    return true
  }

  private async runGit(
    fn: () => Promise<void>,
    busyKey: string
  ): Promise<boolean> {
    if (this.state.busy !== null) return false
    this.update({ busy: busyKey })
    try {
      await fn()
      this.update({ busy: null })
      await this.refresh()
      return true
    } catch (err) {
      this.update({ busy: null })
      const message = err instanceof Error ? err.message : String(err)
      await this.refresh()
      const status = this.state.status
      if (
        status !== null &&
        status.conflictCount > 0 &&
        /conflict/i.test(message)
      ) {
        this.maybeRaiseConflicts(status, true)
      } else {
        this.toast('error', message)
      }
      return false
    }
  }
}

export const store = new AppStore()

;(globalThis as unknown as Record<string, unknown>).__aspenStore = store

const StoreContext = createContext(store)

export function useStoreState(): AppState {
  return useSyncExternalStore(store.subscribe, store.getSnapshot)
}

export function useStore(): AppStore {
  return useContext(StoreContext)
}
