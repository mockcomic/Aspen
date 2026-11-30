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
  CreateRepoRequest,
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
  SettingsPatch,
  SignInChallenge,
  StashEntry,
  WorkflowKind
} from '../../shared/models'
import type { MenuAction } from '../../shared/ipc'
import { scriptCommandLine, type PackageScripts } from '../../shared/scripts'
import type { ThemeId } from '../../shared/themes'
import { themeBase } from '../../shared/themes'
import { DONATE_URL } from '../../shared/links'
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
import { aiLooksUnconfigured } from './progressive'
import type { AiBatchOutcome, AiBatchState } from './ai-batch'
import { summarizeAiBatch } from './ai-batch'
import { call, onMenuAction, onRepoChanged, onReposChanged, onUpdateState } from './api'

export interface ToastAction {
  readonly label: string
  readonly onClick: () => void
}

export interface Toast {
  readonly id: number
  readonly kind: 'info' | 'error' | 'success'
  readonly text: string
  /** Buttons rendered inside the toast (e.g. Undo after a commit). */
  readonly actions?: ReadonlyArray<ToastAction>
}

export interface ConfirmRequest {
  readonly title: string
  readonly message: string
  readonly confirmLabel: string
  /**
   * The verb's own colour. Confirmations that throw work away answer in Alarm
   * Red; confirmations that keep or create work stay Commit Green — see
   * DESIGN.md, "Named Hues Do Jobs".
   */
  readonly tone?: 'danger'
  /** Optional second, destructive-flavoured button ("Delete anyway"). */
  readonly altLabel?: string
  readonly onAlt?: () => void
  readonly onConfirm: () => void
}

/** The work modes of the command desk; Scripts joins when the repo has a
 *  package.json with scripts (see visibleDeskTabs in App.tsx). */
export type DeskView =
  | 'review'
  | 'history'
  | 'outbox'
  | 'conflicts'
  | 'stash'
  | 'scripts'

/**
 * One pending "run this script in the terminal" request, handed from the
 * Scripts desk to the terminal panel. `nonce` bumps on every press, so
 * clicking the same script twice opens two tabs; the panel consumes the
 * request (clearTerminalRun) once it has added its tab.
 */
export interface TerminalRunRequest {
  /** The exact line to type, e.g. `npm run dev`. */
  readonly command: string
  /** Tab-strip label, e.g. `npm run dev`. */
  readonly label: string
  readonly nonce: number
}

/**
 * One repository's docked-terminal panel, durable across repository switches
 * and app restarts. `strip` is the tab list (pure data, src/terminal-tabs.ts);
 * a panel that returns to a repository re-attaches to the shells that are
 * still running in main (keyed by repo and tab slot) instead of spawning
 * duplicates. A repo "has a terminal open" when `open` is true or `strip`
 * still holds tabs (the panel closed but its shells kept running).
 */
export interface RepoTerminalState {
  /** The panel is docked for this repository right now. */
  readonly open: boolean
  /** The tab strip: which tabs live here and which is in front. */
  readonly strip: TabStrip
}

/**
 * The AI merge agent's conversation for one conflicted file. While `busy`
 * the agent is thinking; when `questions` is set it is waiting for answers;
 * `error` is shown inline in the dialog with a retry.
 */
export interface AiMergeState {
  readonly path: string
  readonly busy: boolean
  readonly questions: ReadonlyArray<MergeQuestion> | null
  /** Completed ask/answer rounds, replayed to the agent on each call. */
  readonly exchanges: ReadonlyArray<MergeExchange>
  readonly error: string | null
}

/**
 * Which one-time coaching moments this install has already passed. Stored in
 * renderer localStorage like the layout widths and drafts: they record a
 * reader's progress, not git state, so they never round-trip through main.
 */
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
      /* storage unavailable: the hint just shows again */
    }
  }
  return flags
}

function writeHintFlag(key: keyof HintFlags, value: boolean): void {
  try {
    localStorage.setItem(`aspen.hints.${key}`, value ? '1' : '0')
  } catch {
    /* best-effort persistence */
  }
}

export interface RepoDraft {
  summary: string
  description: string
  checked: Set<string>
}

/** A commit message draft being rewritten in place. */
export interface AmendState {
  readonly sha: string
  readonly summary: string
  readonly description: string
}

/** What the commit box just produced, so the toast can offer an undo. */
export interface LastCommitState {
  readonly sha: string
  readonly summary: string
  readonly description: string
  readonly paths: ReadonlyArray<string>
  /**
   * True by construction: a commit Aspen has not had the chance to push yet is
   * not on the remote, and amending one that was there leaves the remote
   * holding a different commit — which is why the undo of an amend may need a
   * force-push too. A post-commit hook that pushes is the one case that makes
   * this stale, and only until the next history load.
   */
  readonly unpushed: boolean
}

export interface AppState {
  /** Every stored repository, including folders missing on disk (flagged). */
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
  /** Text in the command strip's filter; scopes the current view. */
  readonly deskFilter: string
  readonly selectedStashIndex: number | null
  /** Line-count stats behind the commit tray's scope line (`N of M · +A −D`). */
  readonly scopeAdds: number
  readonly scopeDels: number
  readonly scopeLoading: boolean
  readonly selectedFilePath: string | null
  readonly selectedFileDiff: string | null
  readonly selectedFileError: string | null
  /** Media preview bytes when the selected file is an image/video/audio/model. */
  readonly selectedFilePreview: FilePreview | null
  readonly selectedCommit: CommitInfo | null
  readonly commitFiles: ReadonlyArray<FileStatus>
  readonly commitFilesLoading: boolean
  readonly commitFilesError: string | null
  readonly selectedCommitFilePath: string | null
  readonly selectedCommitFileDiff: string | null
  readonly selectedCommitFileError: string | null
  /** Media preview bytes from the selected commit's tree. */
  readonly selectedCommitFilePreview: FilePreview | null
  readonly drafts: ReadonlyMap<string, RepoDraft>
  readonly amend: AmendState | null
  readonly lastCommit: LastCommitState | null
  readonly stashes: ReadonlyArray<StashEntry>
  readonly identity: GitConfigInfo | null
  readonly remoteUrl: string | null
  /**
   * Targets for the strip's "Open in" menu: whatever the main process
   * detected on this machine. Refreshed when the dropdown opens; an empty
   * list simply means no supported editors were found.
   */
  readonly externalApps: ReadonlyArray<ExternalApp>
  /**
   * Each repository's docked-terminal panel state, keyed by repo id. The panel
   * stays open across a repository switch: the PTY sessions live in main
   * (src/main/terminal.ts) and a panel that comes back re-attaches to them by
   * (repo, tab slot), so a running shell is never killed just because the user
   * opened another repository. Only an explicit per-tab close ends a session.
   */
  readonly terminals: Readonly<Record<string, RepoTerminalState>>
  /**
   * The selected repository's package.json scripts (Scripts desk). Null
   * while unloaded or after a read failure — the tab simply stays hidden.
   */
  readonly packageScripts: PackageScripts | null
  /**
   * A script Run press waiting for the terminal panel to open a tab for it
   * (see TerminalRunRequest); transient renderer state, never persisted.
   */
  readonly terminalRun: TerminalRunRequest | null
  readonly busy: string | null
  /**
   * The last `git push` here was rejected because the remote branch moved
   * ahead — a state with exactly one recovery (pull, then push), so the sync
   * buttons convert into the compound Pull & Push verb instead of answering
   * with an error toast. Transient renderer state: any successful sync op, a
   * failed pull, or a repo/branch change retires it, and once a fresh status
   * shows the branch genuinely diverged the verb persists on git truth alone.
   */
  readonly pushNeedsPull: boolean
  /**
   * The fork dialog: open, plus main's validated preflight (the parent
   * repository and the accounts allowed to carry the fork). Opening goes
   * through main, so the dialog never renders a flow that would fail — a
   * repository whose remotes make it ambiguous throws before `showFork`
   * turns true.
   */
  readonly showFork: boolean
  readonly forkPreflight: ForkPreflight | null
  readonly aiBusy: boolean
  /** The AI merge agent's live conversation about one conflicted file. */
  readonly aiMerge: AiMergeState | null
  /** A running ✨ Resolve all pass over every conflicted file, if any. */
  readonly aiBatch: AiBatchState | null
  /** Last completing-verb success, so the button that did it can celebrate. */
  readonly celebration: CelebrationPulse | null
  readonly settings: PublicSettings | null
  /** Signed-in hosted accounts (GitHub/GitLab); tokens never cross the bridge. */
  readonly accounts: ReadonlyArray<AccountInfo>
  /**
   * Account avatars as data: URLs (main fetches them so the CSP stays
   * local-only), keyed by account id; absent = not fetched yet, null =
   * unavailable (initials render instead).
   */
  readonly avatars: Readonly<Record<string, string | null>>
  /** An in-flight browser sign-in (GitHub one-time code / GitLab PKCE redirect), if any. */
  readonly signIn: SignInChallenge | null
  /** Last sign-in failure, shown inline by the sign-in panel. */
  readonly signInError: string | null
  readonly toasts: ReadonlyArray<Toast>
  readonly showSettings: boolean
  /**
   * The Preferences dialog was opened from ✨ Generate while the AI agent
   * still reads as unconfigured; the dialog shows the pointer note once.
   */
  readonly settingsAiNote: boolean
  readonly hints: HintFlags
  readonly showClone: boolean
  /**
   * The create/publish dialog: `'new'` builds a local repo (and can publish
   * it right away), `'publish'` takes the selected origin-less repository
   * online. One dialog, two modes — the account/owner/visibility picker is
   * identical.
   */
  readonly repoDialog: 'new' | 'publish' | null
  readonly showRepoManager: boolean
  /** The "Stash changes" dialog, opened by the Review toolbar's Stash verb. */
  readonly showStash: boolean
  readonly showNewBranch: boolean
  readonly newBranchBase: string | null
  readonly renameBranchTarget: string | null
  readonly mergeBranchOpen: boolean
  readonly showAbout: boolean
  /** The self-update flow's latest phase (main pushes UPDATE_STATE_CHANNEL). */
  readonly update: UpdateState | null
  readonly confirm: ConfirmRequest | null
  /**
   * The needs-attention prompt: a centered dialog for states that wait on
   * the user — conflicts that just appeared, a rejected push, a revoked
   * account, an update. Unlike `confirm` it approves nothing, and unlike a
   * toast it stands until acted on or deferred with Later. See
   * src/renderer/src/attention.ts.
   */
  readonly attention: AttentionRequest | null
  readonly initError: string | null
  readonly lastRefreshedAt: number | null
}

export type CelebrationKind = 'commit' | 'push'

/** A one-shot success signal; the nonce changes on every event so
 *  components can re-trigger even when the same verb fires twice. */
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
  selectedStashIndex: null,
  scopeAdds: 0,
  scopeDels: 0,
  scopeLoading: false,
  selectedFilePath: null,
  selectedFileDiff: null,
  selectedFileError: null,
  selectedFilePreview: null,
  selectedCommit: null,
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
  externalApps: [],
  terminals: {},
  packageScripts: null,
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

/**
 * The docked-terminal panels (open flag, tab strip, and the tab→session id
 * map) survive restarts exactly like the layout widths do. The pre-reattach
 * builds kept a single global open boolean under `aspen.terminalOpen`; if that
 * key is still around we honour it as the open preference for the *current*
 * repository the first time its state is read, then forget it.
 */
const TERMINAL_KEY = 'aspen.terminals'

/** Deserialized per-repo terminal state from localStorage; {}-safe. */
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
    /* storage unavailable: the panels just start closed next time */
  }
}

/** Clamp a persisted strip to just its tabs so a corruped entry can't lock
 *  the panel. A missing strip is an empty one. */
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

/**
 * Central observable store + action set — a compact take on the
 * AppStore/Dispatcher split observed in the shipped app; per-repository
 * commit drafts mirror its repository state cache and also survive restarts.
 */
export class AppStore {
  private state: AppState = initialState
  private listeners = new Set<() => void>()
  private inited = false
  private draftSaveTimer: ReturnType<typeof setTimeout> | null = null
  private logDebounce: ReturnType<typeof setTimeout> | null = null
  /** Cadence timer for the background fetch; null = automatic fetch is off. */
  private autoFetchTimer: ReturnType<typeof setInterval> | null = null
  /** Path of the repo whose background fetch is still in flight. */
  private autoFetchInFlight: string | null = null
  private refreshing = false
  private pendingRefresh = false
  /**
   * The in-flight `refresh()` run's promise. A coalesced request awaits this
   * instead of returning immediately, so a caller that asks for a re-read
   * learns when its pass — the run's drain, not just the pass already
   * streaming — has actually landed.
   */
  private refreshInFlight: Promise<void> = Promise.resolve()
  /**
   * Monotonic Run-press counter; the terminal panel dedupes on it, so it
   * must never rewind — the request itself is cleared once taken, and a
   * nonce derived from it would let a second press of the same script look
   * already-seen.
   */
  private runNonce = 0
  /**
   * The cause line the next conflict raise should carry, set by the verb
   * whose operation paused (`Merging "feat" into "main"`). Consumed once by
   * the raise that follows, so a stale caption can never ride an unrelated
   * later episode.
   */
  private attentionCause: string | null = null
  /** The conflicted set dismissed with Later; it does not re-prompt until
   *  the set changes or the count returns to zero (a fresh episode). */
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
    const id = ++toastId
    this.update({ toasts: [...this.state.toasts, { id, kind, text, actions }] })
    const lifetime = actions !== undefined && actions.length > 0 ? 20_000 : kind === 'error' ? 9_000 : 5_000
    setTimeout(() => this.dismissToast(id), lifetime)
  }

  dismissToast(id: number): void {
    this.update({ toasts: this.state.toasts.filter(t => t.id !== id) })
  }

  /** Fire the one-shot success signal for a completing verb (Commit/Push). */
  celebrate(kind: CelebrationKind): void {
    // Passing a verb also retires the matching coaching hint, once, globally.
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
        /* storage full or unavailable: drafts are a convenience only */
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
      // Best-effort pass over the stored accounts: refreshed names/avatars,
      // and a toast for anything the provider now rejects.
      void this.loadAvatars()
      void this.syncAccounts()

      const lastPath = localStorage.getItem('aspen.lastRepo')
      // Missing folders never open silently — the manager surfaces them.
      const usable = repositories.filter(r => !r.missing)
      const selected =
        usable.find(r => r.path === lastPath) ?? usable[0] ?? null
      if (selected !== null) {
        await this.selectRepo(selected)
      }
    } catch (err) {
      this.inited = false // let the error banner's Retry button actually retry
      this.update({
        initError: err instanceof Error ? err.message : String(err)
      })
      this.toast('error', err instanceof Error ? err.message : String(err))
    }

    // Arm the cadence even when the list was empty: a tick against no
    // repository says nothing at all, and selecting the first repo re-phases
    // the timer anyway. Placed above the listeners guard so a retried init
    // still arms it.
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
        // While the merge agent holds a file mid-conversation, its
        // half-written content must not repaint the desk underneath it.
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
  }

  private applyTheme(theme: ThemeId): void {
    // Replace any previous listener instead of stacking one per settings save.
    if (this.mediaQuery !== null && this.mediaHandler !== null) {
      this.mediaQuery.removeEventListener('change', this.mediaHandler)
    }
    this.mediaQuery = null
    this.mediaHandler = null

    // Cache the raw setting so main.tsx can re-apply it synchronously
    // before first paint on the next launch — a saved custom palette
    // should never flash through Primer first.
    try {
      window.localStorage.setItem('aspen.theme', theme)
    } catch {
      /* private-mode storage: first-paint cache is best-effort */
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
      // data-theme names the palette block; data-theme-base keeps the
      // inherited Primer block of the same family selected underneath it.
      const base = themeBase(theme, false)
      document.documentElement.setAttribute('data-theme', theme)
      document.documentElement.setAttribute('data-theme-base', base)
    }
  }

  private async handleMenuAction(action: MenuAction): Promise<void> {
    // Menu accelerators bypass the disabled buttons; without this gate a
    // second Ctrl+Enter double-commits and Ctrl+Shift+{P,U} run git
    // concurrently and hit index-lock errors. Read-only refresh is exempt —
    // as are the donate and check-for-updates one-offs, neither of which
    // touches the working tree.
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
    }
  }

  // ------------------------------------------------------------------ repos

  async selectRepo(repo: Repository): Promise<void> {
    localStorage.setItem('aspen.lastRepo', repo.path)
    // Hydrate the persisted draft into visible state so the commit box shows
    // exactly what Enter/Ctrl+Enter would actually commit.
    const drafts = new Map(this.state.drafts)
    drafts.set(repo.path, this.draftFor(repo.path))
    // A prompt about the old repository's state must not ride into the new
    // one, and neither may a cause line or a dismissed set. A running AI
    // pass either — the sequence bump is what makes its loop stop painting
    // and stop writing into the repo the user walked away from.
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
      selectedCommit: null,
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
      terminalRun: null,
      view: 'review',
      deskFilter: '',
      mergeBranchOpen: false,
      showStash: false,
      selectedStashIndex: null,
  scopeAdds: 0,
  scopeDels: 0,
  scopeLoading: false,
      logSearch: '',
      logAuthor: '',
      commits: []
    })
    void call('startWatching', repo.path).catch(() => undefined)
    await Promise.all([
      this.refresh(),
      this.refreshBranches(),
      this.refreshIdentity(),
      this.refreshStashes(),
      this.refreshPackageScripts()
    ])
    try {
      this.update({ remoteUrl: await call('getRemoteUrl', repo.path) })
    } catch {
      this.update({ remoteUrl: null })
    }
    // Switching repositories is itself a fetch: the desk should open on
    // today's counts, not the ones from whenever this repo was last in the
    // chair. Fire-and-forget and after the origin lookup, so a repository with
    // no remote is known to be one; a slow network never delays the switch.
    void this.autoFetch()
    // Re-phase the cadence to the switch, so the first tick is a full interval
    // away rather than seconds after the fetch that just ran.
    this.restartAutoFetchTimer()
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
    } catch (err) {
      this.toast(
        'error',
        `${err instanceof Error ? err.message : String(err)}\n(Is the folder a git repository?)`
      )
    }
  }

  /** Bulk add from the repository manager's native multi-select picker. */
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
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  /**
   * Bulk remove shared by the manager and the header popover's single-remove.
   * `deleteFromDisk` moves whole folders to the Recycle Bin after an explicit
   * warning.
   */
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
          remoteBranches: []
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

  /** Header popover's "Remove this repository" — list-only removal. */
  removeRepository(): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.removeRepositories([repo.id], false)
  }

  // ------------------------------------------------ watch-folder scanning

  /**
   * In-flight store-initiated scans; the REPOS_CHANGED push they trigger
   * still refreshes the list, but the calling action owns the toast so the
   * same folders are never announced twice.
   */
  private quietRepoPushes = 0

  private applyRepoScan(outcome: RepoScanOutcome): void {
    // Captured synchronously: the refresh below crosses an IPC boundary, by
    // which time a store-initiated scan has long since decremented the
    // counter and toasted its own summary.
    const quiet = this.quietRepoPushes > 0
    void (async (): Promise<void> => {
      try {
        const repositories = await call('listRepositories')
        const patch: Partial<AppState> = { repositories }
        const selected = this.state.selectedRepo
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
            remoteBranches: []
          })
          localStorage.removeItem('aspen.lastRepo')
        }
        this.update(patch)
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
        // A failed refresh retries on the next push or app focus.
      }
    })()
  }

  /** Pick (or change) the folder the repository list follows. */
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

  /** Reconcile now — the manager's Rescan button. */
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

  /** Fetch several repositories in a row; reports a per-repo tally. */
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

  /**
   * Clone a URL into `<baseDir>/<folderName>`. Main joins the two, creates the
   * folder and hands back the repository it added, so the desk switches to the
   * clone by object — matching paths across Windows separators by hand is what
   * used to leave a successful clone unselected.
   *
   * `busy` is cleared in a `finally`: a verb that leaves it set on any path
   * other than its own failure silently greys every busy-gated control on the
   * strip, and the next Clone click then looks like a dead button.
   */
  async clone(url: string, baseDir: string, folderName: string): Promise<void> {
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
      /* private-mode localStorage — the dialog's default just stays the scan folder */
    }
    try {
      const repositories = await call('listRepositories')
      this.update({ repositories, showClone: false })
      await this.selectRepo(repo)
      this.toast('success', `Cloned ${repo.name} into ${repo.path}.`)
    } catch (err) {
      // The clone landed; only the celebration failed. Say so with the repo
      // still openable from Manage repositories rather than claiming victory.
      this.toast(
        'error',
        `Cloned ${repo.name}, but Aspen could not open it: ${err instanceof Error ? err.message : String(err)}`
      )
    } finally {
      this.update({ busy: null })
    }
  }

  // ------------------------------------------------- create / publish (new)

  /** Open/close the create/publish dialog; opening refreshes the accounts. */
  setRepoDialog(mode: 'new' | 'publish' | null): void {
    this.update({ repoDialog: mode })
    if (mode !== null) void this.refreshAccounts()
  }

  /** Repository ▸ Publish: only meaningful for the selected origin-less repo. */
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

  /** Owners an account can create repositories under (self + orgs/groups). */
  loadOwners(accountId: string): Promise<ProviderOwner[]> {
    return call('listAccountOwners', accountId)
  }

  /**
   * Create a repository on disk and — when publishing — take it online in
   * the same breath. Mirrors clone(): list refresh, select the new repo,
   * celebrate. A failed publish keeps the local repo (and any origin) so
   * the retry is a plain Push.
   */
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

  /** Publish the selected repository under the chosen account/owner. */
  async publishRepository(o: {
    accountId: string
    owner: string
    name: string
    description: string
    isPrivate: boolean
  }): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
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

  /** Success line every publish ends with, with the in-place view button. */
  private publishSuccessToast(created: RemoteRepository, accountId: string): void {
    const site =
      this.state.accounts.find(a => a.id === accountId)?.provider === 'gitlab'
        ? 'GitLab'
        : 'GitHub'
    this.celebrate('push')
    this.toast('success', `Published to ${created.fullName}.`, [
      {
        label: `View on ${site}`,
        onClick: () => void call('openExternal', created.webUrl)
      }
    ])
  }

  // ------------------------------------------------------ hosted accounts

  private signInTimer: ReturnType<typeof setTimeout> | null = null

  async refreshAccounts(): Promise<void> {
    try {
      this.update({ accounts: await call('listAccounts') })
      void this.loadAvatars()
    } catch {
      /* Account lists are best-effort; the next dialog open retries. */
    }
  }

  /**
   * Boot-time re-validation of every stored account (main owns the logic):
   * updated names/avatars land in the list, and an account whose token was
   * revoked signs itself out — a centered prompt, since everything hosted
   * stops working the moment it happens.
   */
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
      /* Offline at boot: the identities simply stay as last seen. */
    }
  }

  /** Fetch any account avatars this renderer pass has not seen yet. */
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

  /**
   * Token sign-in (works for every provider and every instance). Returns an
   * inline-friendly outcome — the panel renders it next to the token field.
   */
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

  /**
   * Browser sign-in: GitHub's device-code one-time code (the only code
   * sign-in GitHub offers besides a token), GitLab OAuth PKCE. The main
   * process owns the token exchange; this loop only asks "is it done" at
   * the provider's own cadence, so closing the dialog never strands the
   * sign-in — it completes on the next poll wherever the UI happens to be.
   */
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
        /* The panel always offers the link again manually. */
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

  /**
   * One page of an account's hosted repositories. A non-empty `search` is
   * applied provider-side (GitHub Search API / GitLab `?search=`); the pane
   * re-filters loaded items client-side too.
   */
  async listRemoteRepos(
    accountId: string,
    search: string,
    cursor: string | null,
    sort?: RemoteRepoSort
  ): Promise<RemoteRepoPage> {
    return call('listRemoteRepositories', accountId, { search, cursor, perPage: 50, sort })
  }

  // ---------------------------------------------------------------- refresh

  async refresh(options?: { silent?: boolean }): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return

    // Coalesce bursts (a watcher firing per keystroke-save) into one re-read.
    // A request arriving mid-run awaits the run rather than returning while
    // stale data is still on screen: the drain is guaranteed to execute a
    // pass after this request set `pendingRefresh`, so the resolved await
    // means the re-read happened. `checkoutBranch` relies on that to keep the
    // desk blocked until the post-switch status is genuinely painted.
    if (this.refreshing) {
      this.pendingRefresh = true
      return this.refreshInFlight
    }
    this.refreshing = true
    this.refreshInFlight = this.refreshPasses(repo, options)
    return this.refreshInFlight
  }

  /** One refresh run: re-read, then drain whatever was requested meanwhile. */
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
          // Repo may have changed under an in-flight fetch; drop the result
          // instead of painting repo A's status over repo B.
          if (this.state.selectedRepo?.path !== repo.path) return
          const draft = this.draftFor(repo.path)
          const valid = new Set(status.files.map(f => f.path))
          // While amending, `checked` holds the tip commit's paths, which are
          // identical to HEAD and therefore absent from status.files — pruning
          // them here silently guts the amend scope. Skip pruning then.
          const validCheck = this.state.amend !== null ? draft.checked : valid
          const checked = new Set([...draft.checked].filter(p => validCheck.has(p)))
          this.update({
            status,
            statusError: null,
            lastRefreshedAt: Date.now(),
            initError: null
          })
          // One cheap root read per refresh keeps the Scripts desk honest
          // when package.json is edited outside the app; it guards the repo
          // itself and never disturbs the status flow around it.
          void this.refreshPackageScripts()
          // A pull or edit that newly produces conflicts interrupts the
          // review flow — the one state allowed to move the visitor — and
          // raises the centered prompt that names the files and the options.
          if (status.conflictCount > 0 && prevConflicts === 0) {
            if (this.state.view === 'review') {
              // The desk moves on its own: the incoming queue and pane fade
              // in, and nothing that did not change is asked to move.
              this.update({ view: 'conflicts' })
            }
            this.maybeRaiseConflicts(status, false)
          }
          if (status.conflictCount === 0) {
            // A fresh episode may prompt again, and a prompt about conflicts
            // that are gone retires itself — unless a paused operation still
            // wants finishing, in which case the dialog flips to its
            // continue-or-abort question.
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
              selectedFilePreview: null
            })
          }
          if (this.state.view === 'history' || this.state.view === 'outbox') await this.loadLog(false)
        } catch (err) {
          this.update({
            // A silent (watcher-driven) re-read must not blank a status the
            // user is looking at — keep the stale truth over a transient
            // blink, exactly like statusError does below. A mid-pass
            // AttentionDialog would otherwise vanish on one hiccup.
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
      this.update({
        stashes,
        selectedStashIndex:
          sel !== null && stashes.some(s => s.index === sel)
            ? sel
            : stashes[0]?.index ?? null
      })
    } catch {
      this.update({ stashes: [], selectedStashIndex: null })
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

  /**
   * Re-read the repository root's package.json scripts for the Scripts desk
   * — the same shape as refreshStashes: a read failure just hides the tab
   * (null), never a toast, because refresh runs on every watcher push.
   */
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

  /**
   * Press ▶ on a Scripts row: dock the terminal panel if it is closed and
   * hand the panel a one-line run request (typed into the new tab's shell).
   * The nonce bumps per press, so the same script twice opens two tabs.
   */
  runScript(name: string): void {
    const info = this.state.packageScripts
    if (info === null) return
    const command = scriptCommandLine(info, name)
    // Unquotable names carry no ▶ (ScriptRow), so this is belt-and-braces:
    // never type a command line we cannot vouch for.
    if (command === null) return
    const repo = this.state.selectedRepo
    if (repo === null) return
    if (!this.terminalOf(repo.id).open) this.toggleTerminal()
    this.runNonce += 1
    this.update({ terminalRun: { command, label: command, nonce: this.runNonce } })
  }

  /** The terminal panel took the pending run request; forget it. */
  clearTerminalRun(): void {
    if (this.state.terminalRun !== null) this.update({ terminalRun: null })
  }

  /** Loads one page of history into state (used by refresh and paging). */
  private async loadLog(append: boolean): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const skip = append ? this.state.commits.length : 0
    this.update({ commitsLoading: true, logError: null })
    try {
      const query: LogQuery = {
        maxCount: PAGE_SIZE,
        skip,
        search: this.state.logSearch,
        author: this.state.logAuthor,
        // The pill restricts the walk; off it, the rows still need their
        // outgoing marks, so the history list says the same thing the pill
        // would. The hub's one-row log asks for neither.
        // The Outbox desk restricts the walk to the outgoing range; off it,
        // the rows still need their outgoing marks, so the history list says
        // the same thing the Outbox badge does. The hub's one-row log asks
        // for neither.
        unpushed: this.state.view === 'outbox' ? 'only' : 'mark'
      }
      const page = await call('getLog', repo.path, query)
      if (this.state.selectedRepo?.path !== repo.path) return
      this.update({
        commits: append ? [...this.state.commits, ...page] : page,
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

  /**
   * Name the outgoing list directly — the Repository menu's route. The desk
   * switch itself re-loads the log, so this is one debounced reload.
   */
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
    const syncLog = this.state.logSearch !== this.state.deskFilter
    this.update({ view })
    // History and Outbox are the two log-backed desks: whichever the walk
    // runs over, the strip's filter has to stay in sync and the rows reload.
    if (view === 'history' || view === 'outbox') {
      if (syncLog) this.update({ logSearch: this.state.deskFilter })
      if (syncLog || (this.state.commits.length === 0 && !this.state.commitsLoading)) {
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

  /** The command strip's filter: scopes files, commits, or stashes. */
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
  }

  // ----------------------------------------------------------------- files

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
      selectedFilePreview: null
    })
    const entry = this.fileByPath(path)
    // A conflicted media file holds conflict markers on disk — playing that
    // would be nonsense, so the binary-diff panel stays there.
    const preview: Promise<FilePreview | null> =
      entry?.kind === 'conflicted'
        ? Promise.resolve(null)
        : call('getPreview', repo.path, path).catch(() => null)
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
  }

  toggleCheck(path: string): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const draft = this.draftFor(repo.path)
    const checked = new Set(draft.checked)
    if (checked.has(path)) checked.delete(path)
    else checked.add(path)
    this.setDraft(repo.path, { checked })
    void this.selectFile(path)
  }

  setAllChecked(checked: boolean): void {
    const repo = this.state.selectedRepo
    if (repo === null || this.state.status === null) return
    this.setDraft(repo.path, {
      checked: checked ? new Set(this.state.status.files.map(f => f.path)) : new Set()
    })
  }

  private scopeToken = 0

  /**
   * Refreshes the tray's scope stats: the added/removed line totals across
   * exactly the commit scope (staged baseline ∪ ticked paths), so "what
   * will ship" is honest before commit.
   */
  async recomputeScope(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const draft = this.state.drafts.get(repo.path)
    const checked = draft?.checked ?? new Set<string>()
    // The scope line must match what Commit ships: staged baseline ∪ ticked.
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
    const paths = [...scopeSet].slice(0, 40)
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

  /**
   * Discard only the ticked files — the selection-based sibling of
   * "Discard all", for the moment you've ticked a subset to get rid of.
   * Unticks the discarded paths in the draft so the commit scope and the
   * tray's "+N −M" line never carry ghosts of files that no longer differ.
   */
  discardSelectedChanges(): void {
    const repo = this.state.selectedRepo
    const status = this.state.status
    if (repo === null || status === null) return
    const draft = this.draftFor(repo.path)
    const paths = status.files.filter(f => draft.checked.has(f.path)).map(f => f.path)
    if (paths.length === 0) return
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
        selectedFilePreview: null
      })
    }
  }

  /** One-click resolution of a conflicted file. */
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

  // ------------------------------------------------------------ AI merge agent

  /** Ask the agent to merge one conflicted file; it asks back if unsure. */
  startAiMerge(path: string): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    // One merge-agent conversation at a time: a question mid-batch would talk
    // over the pass that is already working the list (and the other way round).
    if (this.state.aiMerge !== null || this.state.aiBatch !== null) return
    // Same progressive rule as ✨ Generate: an obviously unconfigured agent
    // goes to Preferences instead of firing a doomed request.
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

  /** Answer the agent's open questions and let it finish the merge. */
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

  /** Re-run the current turn after an error; answers already sent are kept. */
  retryAiMerge(): void {
    const current = this.state.aiMerge
    const repo = this.state.selectedRepo
    if (current === null || repo === null || current.busy) return
    this.aiMergeSeq++
    this.update({ aiMerge: { ...current, busy: true, error: null } })
    void this.runAiMerge(this.aiMergeSeq, current.path, current.exchanges)
  }

  /** Leave the conversation; an in-flight turn is aborted first. */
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
    // A stale turn must not repaint a conversation the user replaced or left.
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

  // --------------------------------------------- AI merge agent: the batch pass

  /**
   * Run the merge agent over every conflicted file, one after another.
   *
   * Sequential on purpose: an endpoint fired in parallel answers with 429s, and
   * a reader watching the queue wants each row to clear in turn. No file may ask
   * back mid-pass — the agent runs in forced mode and anything it still will not
   * guess is reported as untouched rather than interrupting the run with the
   * conversation the per-file ✨ AI button already offers. Every conflicted path
   * the status holds goes into the pass, not just the filtered subset the queue
   * happens to show.
   */
  resolveAllConflictsWithAi(): void {
    const repo = this.state.selectedRepo
    const status = this.state.status
    if (repo === null || status === null) return
    // One merge-agent conversation at a time: a batch would talk over the top of
    // an open question, and a question would strand a batch mid-flight.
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

  /** Quit the pass between files; an in-flight request is aborted as well. */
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

  /**
   * Invalidate every in-flight AI conversation (single-file merge and the
   * Resolve-all pass). Sequence bumps make the loops' mine() guards false,
   * so a superseded pass stops painting state and stops landing writes;
   * cancel the current request too so main aborts the HTTP call and the
   * file write, not just the loop. Callers clear the visible state.
   */
  private supersedeAiWork(): void {
    const batch = this.state.aiBatch
    const repo = this.state.selectedRepo
    this.aiMergeSeq++
    this.aiBatchSeq++
    if (batch !== null && repo !== null) {
      void call('cancelAiResolve', repo.path, batch.current).catch(() => undefined)
    }
  }

  private async runAiBatch(
    seq: number,
    repoPath: string,
    paths: ReadonlyArray<string>
  ): Promise<void> {
    // A pass that Stop or a repo switch superseded must stop painting state.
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
        // Stopped mid-file: main aborted this path and the sequence moved on.
        if (message === 'cancelled' || !mine()) return
        // The outcome detail lands inside a sentence in the summary toast;
        // an endpoint rejection carries up to 300 chars of the provider's
        // raw JSON body — keep the headline, drop the payload.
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
    // The viewer may sit on a file the pass just merged — its diff is the one
    // pane a silent status refresh cannot repair.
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
          // A running AI pass would otherwise land its in-flight merge on
          // top of the freshly restored worktree (writeFile + git add after
          // --abort), and every remaining file would misreport as failed.
          // Tear the pass down first, exactly like Stop does.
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

  // ------------------------------------------------------- shell integration

  async revealFile(path: string): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    await this.guarded(() => call('revealInFolder', repo.path, path), 'reveal')
  }

  /**
   * Re-run the main-side detection for the "Open in" menu. Deliberately not
   * `guarded`: a fast probe must not flip `busy` and grey out the strip —
   * the menu keeps showing the previous list until fresh results arrive.
   */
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

  /**
   * The current repository's panel state, or an empty default when it has
   * none yet — the panel and the picker badges read through this, never the
   * map directly.
   */
  private terminalOf(repoId: string): RepoTerminalState {
    const existing = this.state.terminals[repoId]
    if (existing !== undefined) return existing
    return { open: false, strip: emptyStrip }
  }

  /** Replace the current repository's panel entry in state and persist. */
  private writeTerminal(repo: Repository, entry: RepoTerminalState): void {
    const terminals = { ...this.state.terminals, [repo.id]: entry }
    writeTerminals(terminals)
    this.update({ terminals })
  }

  /**
   * Dock or undock the integrated terminal panel (⋯ menu, View menu,
   * Ctrl+`), per repository. Closing only collapses the dock — the PTY
   * sessions keep running and re-attach when the panel reopens, so a shell
   * mid-`npm test` is never interrupted just by hiding it. (The per-tab × is
   * the explicit kill.) A silent refresh still runs on close, because shells
   * may have edited the working tree.
   */
  toggleTerminal(): void {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const current = this.terminalOf(repo.id)
    const next = !current.open
    // Opening onto an empty strip gives it its first shell (the panel would
    // otherwise mount with zero tabs). Previously this honour migrated the
    // legacy global open pref; the readable per-repo panels supersede it.
    const strip = !next && current.strip.tabs.length === 0 ? emptyStrip : current.strip
    this.writeTerminal(repo, { ...current, open: next, strip })
    if (!next) void this.refresh({ silent: true })
  }

  /**
   * The renderer panel committed a new tab strip for the current repository
   * (open/close/switch of tabs and the new-tab press). Closing the last tab
   * is folded in here: an empty strip undocks the panel but keeps its shells'.
   */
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

  private async guarded(
    fn: () => Promise<void>,
    busyKey: string
  ): Promise<void> {
    this.update({ busy: busyKey })
    try {
      await fn()
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    } finally {
      this.update({ busy: null })
    }
  }

  // ---------------------------------------------------------------- commit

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
    if (repo === null || status === null) return
    const draft = this.draftFor(repo.path)

    if (draft.summary.trim().length === 0) {
      this.toast('error', 'Enter a commit summary first.')
      return
    }
    // Staged files are the commit baseline; ticking only adds to it.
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

    this.update({ busy: 'commit' })
    const summary = draft.summary.trim()
    try {
      const sha =
        this.state.amend === null
          ? await call(
              'commitPaths',
              repo.path,
              summary,
              draft.description,
              selected,
              staged
            )
          : await call(
              'amendCommit',
              repo.path,
              summary,
              draft.description,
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
        lastCommit: {
          sha,
          summary,
          description: draft.description,
          // Undo re-checks the whole shipped scope: after the soft reset
          // those paths are all staged again, so the ticks just mirror the
          // baseline they will commit on the next press.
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
    } catch (err) {
      this.update({ busy: null })
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  private identityMissing(): boolean {
    const identity = this.state.identity
    return (
      identity !== null &&
      (identity.name === null || identity.email === null)
    )
  }

  /** Loads the latest commit into the commit box for rewriting. */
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
        amend: { sha: latest.sha, summary: latest.summary, description: latest.body },
        busy: null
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
    // No just-created Aspen commit: Undo still works as a generic
    // "uncommit the tip" over whatever the history shows first. The
    // expected-sha guard in main rejects a stale listing before touching
    // history, so a moved tip just surfaces as its own refusal.
    const tip = this.state.commits[0]
    if (tip === undefined) {
      this.toast('error', 'There is no commit to undo.')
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

  /**
   * Uncommits the selected commit — the history view's counterpart to
   * Revert: the commit leaves the branch and its changes land in the commit
   * box, instead of a new inverse commit being added. The tip leaves by soft
   * reset; any older commit is rebased out in main, which refuses a dirty
   * tree or a rewrite that would conflict (the rollback keeps history whole).
   */
  uncommitSelectedCommit(): void {
    const commit = this.state.selectedCommit
    if (this.state.selectedRepo === null || commit === null) {
      this.toast('error', 'Select a commit first.')
      return
    }
    this.uncommit(commit)
  }

  /**
   * The same uncommit, asked of a commit named by its row rather than by the
   * selection — what the list's hover verb needs, so a click on row five acts
   * on row five whatever is open in the detail pane.
   */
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

  /**
   * The Outbox desk's "Uncommit all": one guarded soft reset removes every
   * unpushed commit at once and leaves their combined diff staged in
   * Review. The commit box gets the newest commit's message with the other
   * removed summaries listed under it, so nothing typed is lost to the
   * squish. Refusals (a merge in the range, a moved HEAD, a range that is
   * not a straight line) surface as the main-process error and change
   * nothing — the per-row Uncommit stays the way through.
   */
  uncommitAllUnpushed(): void {
    const repo = this.state.selectedRepo
    if (repo === null) {
      this.toast('error', 'Open a repository first.')
      return
    }
    const outgoing = this.state.commits.filter(c => c.unpushed)
    if (outgoing.length === 0) {
      this.toast('info', 'Nothing is waiting to be undone.')
      return
    }
    const [newest] = outgoing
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
              await call('uncommitAllUnpushed', repo.path, newest.sha)
            }, 'undo')
            if (!ok) return
            this.setDraft(repo.path, {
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

  /**
   * Shared confirm → guarded uncommit → refill-the-commit-box flow behind
   * Undo and Uncommit. `paths` rides along when Aspen just produced the
   * commit (the toast's Undo); otherwise the scope is read from the commit
   * itself when the dialog is confirmed. `unpushed` is the commit's own
   * answer, which is what decides the force-push warning.
   */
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
    const isTip = this.state.commits[0]?.sha === sha
    // Whether this costs a force-push is git's fact about the commit, not
    // something to reconstruct from a row's position: the flag arrives with
    // every log entry, so it stays right on a filtered list, on the Unpushed
    // list, and for a commit that is not on this page at all.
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
            // runGit reports failure via its boolean, not a rejection: on a
            // refused uncommit (tip moved, repo moved on, conflicting
            // rewrite) the user's current draft must survive untouched and
            // the Undo offer must stay alive.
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

  // ------------------------------------------------------------- AI agent

  async generateCommitMessage(): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    const draft = this.draftFor(repo.path)

    // Same scope rules as committing: the message describes the staged
    // baseline plus the ticked files, never just what is ticked.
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

    // An agent that can only answer 401 should not be asked: route the click
    // to the dialog that fixes it (with a pointer note) when hints are on.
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
          // The typed message is lost, not kept: this confirmation destroys work.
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

  // ----------------------------------------------------------------- sync

  async doSync(op: 'fetch' | 'pull' | 'push'): Promise<boolean> {
    const repo = this.state.selectedRepo
    if (repo === null) return false
    this.update({ busy: op })
    try {
      const output = await call(op, repo.path)
      // Any sync that lands proves the remote picture again — retire the
      // rejected-push flag (and its prompt); a still-diverged branch re-arms
      // the verb from git truth on the refresh below.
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
        // The contribution half of the push verb: the branch is on the
        // remote, so the natural next step is offered right here. When the
        // branch is the default branch (or nothing sensible to compare),
        // main's createPullRequest answers with the reason as a toast.
        this.toast(
          'success',
          `Pushed — ${summary.slice(0, 140)}`,
          [{ label: 'Create Pull Request', onClick: () => void this.createPullRequest() }]
        )
        this.celebrate('push')
      } else {
        this.toast('success', `${done} — ${summary.slice(0, 140)}`)
      }
      await this.refresh()
      void this.refreshBranches()
      void this.refreshStashes()
      if (this.state.view === 'history' || this.state.view === 'outbox') void this.loadLog(false)
      return true
    } catch (err) {
      // A failed pull retires the compound-verb flag: the conflicts dialog
      // (or the raw error toast) owns the recovery from here, and a later
      // divergence re-arms the verb from the next status read.
      this.update({
        busy: null,
        ...(op === 'pull' ? { pushNeedsPull: false } : {})
      })
      const message = err instanceof Error ? err.message : String(err)
      let conflictedNow = false
      if (isNoOriginMessage(message)) {
        // No origin remote — the verb could not run. The one-click recovery
        // is Publish (or add a remote URL), so name it outright instead of
        // surfacing git's raw `origin does not appear to be a git
        // repository`. Applies to push, pull and fetch alike.
        this.toast('error', message, [
          { label: 'Publish repository…', onClick: () => void this.openPublishDialog() }
        ])
      } else if (op === 'push' && isNeedsPullRejectionMessage(message)) {
        // The push was rejected only because the remote moved ahead — the
        // sync verbs convert into Pull & Push (see progressive.ts) AND the
        // centered prompt names the recovery outright, replacing the old
        // info toast. A rejected `(fetch first)` push leaves the
        // remote-tracking refs stale, so fetch once first, best-effort, to
        // make the ahead/behind counts honest before the refresh paints.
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
        // No write access — the other one-click recovery: fork the
        // repository and push to the fork (git/fork.ts). Main only throws
        // this message when a signed-in GitHub account could carry it, so
        // the button always has a dialog with at least one row to show.
        this.toast(
          'error',
          'No write access to this repository — fork it and push to your fork.',
          [{ label: 'Create Fork', onClick: () => void this.openForkDialog() }]
        )
      } else {
        // A pull that stopped on conflicts leaves the repo mid-merge: refresh
        // first and caption the conflicts prompt that observes the new state,
        // so the dialog — not a raw CONFLICT dump — owns the explanation.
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
        // The operation the visitor just ran always re-asks, even a set they
        // deferred earlier.
        this.maybeRaiseConflicts(this.state.status, true)
      }
      return false
    }
  }

  /**
   * The action behind the compound Pull & Push verb: pull, and only if that
   * lands cleanly (no conflict stopping it, no new failure) retry the push. A
   * conflicted pull leaves the merge banner up instead; a push rejected again
   * (the remote moved during the pull) simply re-arms the same verb.
   */
  async pullThenPush(): Promise<void> {
    if (!(await this.doSync('pull'))) return
    await this.doSync('push')
  }

  // ------------------------------------------------------- forks & PRs

  /**
   * Open the fork dialog for the selected repository. The preflight call is
   * the gate: main validates the remotes and the host's signed-in GitHub
   * accounts first, so a dialog that opens always has at least one account
   * row to render — and a repository it cannot serve answers with the
   * reason as a toast, exactly like any other refused verb.
   */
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

  /**
   * The one-verb fork flow (main: git/fork.ts): fork under `accountId`,
   * rewire origin→fork / parent→upstream, push the current branch. The
   * origin moved, so the header's remote readout is updated from the fork
   * record — the next refresh re-reads the truth anyway, and a failed flow
   * leaves whatever state main reported.
   */
  async createFork(accountId: string): Promise<void> {
    const repo = this.state.selectedRepo
    const pre = this.state.forkPreflight
    if (repo === null || pre === null) return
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

  /**
   * Open the host's new-pull-request form for the current branch. The whole
   * decision (base repository, default branch, fork-vs-same-repo head ref,
   * "pushed yet?") lives in main (git/fork.ts); this is the click.
   */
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

  /**
   * Re-arm the background-fetch cadence from the stored setting. Called
   * whenever the setting or the selection changes, so a Save takes effect
   * immediately and a repo switch restarts the quiet window after the fetch it
   * just triggered. Idempotent; an `Off` setting leaves no timer behind.
   */
  private restartAutoFetchTimer(): void {
    if (this.autoFetchTimer !== null) {
      clearInterval(this.autoFetchTimer)
      this.autoFetchTimer = null
    }
    const every = autoFetchDelayMs(this.state.settings?.autoFetchMinutes)
    if (every === null) return
    this.autoFetchTimer = setInterval(() => void this.autoFetch(), every)
  }

  /**
   * The automatic half of the Fetch verb: one `git fetch --prune origin` on the
   * selected repository, on the configured cadence and once when the selection
   * changes. Deliberately silent — no busy state, no toast — so the desk never
   * disables itself every few minutes and an offline laptop never cries on the
   * clock: the counts, the route readout and the Pull verb are the whole story,
   * updated from git truth by the refresh this lands. The manual verb in the
   * strip is untouched and still reports errors like any other verb.
   */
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
      // The switch may have happened mid-flight; dropping the refresh keeps
      // repo A's counts from painting over repo B (same rule as refresh()).
      if (this.state.selectedRepo?.path !== path) return
      await this.refresh()
      void this.refreshBranches()
      if (this.state.view === 'history' || this.state.view === 'outbox') void this.loadLog(false)
    } catch {
      // Offline, an expired token, a dead remote: the next tick tries again,
      // and a manual Fetch says out loud what this one swallowed.
    } finally {
      if (this.autoFetchInFlight === path) this.autoFetchInFlight = null
    }
  }

  // --------------------------------------------------------------- branches

  /**
   * Switch branches behind the desk-wide busy gate, keyed `checkout`. The
   * gate matters twice over: it suppresses watcher-driven repaints while git
   * rewrites the working tree (an unguarded silent refresh would paint the
   * half-switched tree — the old branch's changes under the new branch's
   * label), and it holds the blocking overlay in App.tsx until the status,
   * branch list and log have all been re-read.
   */
  async checkoutBranch(name: string, fromRemote?: string): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null || this.state.busy !== null) return
    await this.guarded(async () => {
      await call('checkoutBranch', repo.path, name, fromRemote)
      // The rejected-push flag belongs to the branch it fired on — a switch
      // retires it; the fresh status re-arms the verb if the new branch is
      // genuinely diverged.
      this.update({ pushNeedsPull: false })
      await this.refresh()
      await this.refreshBranches()
      void this.loadLog(false)
    }, 'checkout')
  }

  /** Row shortcut: confirm first, then merge (the dialog is its own confirm). */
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

  /**
   * Runs the merge. A conflicted merge is not a dead end: git leaves the
   * repo paused mid-merge, the refresh below moves the desk to the conflicts
   * view and raises the centered prompt naming the files, and the banner
   * offers Continue/Abort — so git's raw CONFLICT error is replaced by that
   * explanation. Modelled on doSync: the refresh must happen on the error
   * path too, which runGit deliberately skips.
   */
  async mergeBranch(name: string, fromRemote?: string): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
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
        // Caption the prompt the refresh below raises — no toast: the dialog
        // that names the files is the whole explanation.
        this.attentionCause = mergeAttentionCause(source, target)
      } else {
        this.toast('error', message)
      }
    }
    await this.refresh()
    if ((this.state.status?.conflictCount ?? 0) > 0 && this.state.status !== null) {
      this.maybeRaiseConflicts(this.state.status, true)
    } else {
      // The raise never happened (no conflicts, or a refresh that failed and
      // left status null) — retire the cause line so it can't caption some
      // unrelated conflicts episode the watcher finds later.
      this.attentionCause = null
    }
    void this.refreshBranches()
    void this.refreshStashes()
    if (this.state.view === 'history' || this.state.view === 'outbox') void this.loadLog(false)
  }

  async createBranch(name: string, startPoint?: string): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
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
          try {
            await call('deleteBranch', repo.path, name, force)
            await this.refreshBranches()
            this.toast('success', `Deleted ${name}`)
          } catch (err) {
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
                    void call('deleteBranch', repo.path, name, true)
                      .then(() => this.refreshBranches())
                      .then(() => this.toast('success', `Deleted ${name}`))
                      .catch(e =>
                        this.toast('error', e instanceof Error ? e.message : String(e))
                      )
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

  // --------------------------------------------------------------- history

  async selectCommit(commit: CommitInfo): Promise<void> {
    const repo = this.state.selectedRepo
    if (repo === null) return
    this.update({
      selectedCommit: commit,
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
    // The committed blob itself, not the working tree: history must show what
    // the commit contains. (Deleted rows have no blob — the fetch answers null.)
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
            // The reverted commit is gone from the tip; keep the selection but
            // refresh the file list which may now be empty.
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
      newBranchBase: commit.sha.slice(0, 10)
    })
  }

  // --------------------------------------------------------------- stash

  /** Opens the stash dialog; the verb itself lives in StashDialog. */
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

  /**
   * Stash every working change under an optional message (subject plus
   * body become the stash commit's message). Resolves true on success so
   * the dialog can close itself; failures already carry an error toast.
   */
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
        selectedStashIndex: 0
      })
    }
    return ok
  }

  /**
   * ✨ inside the stash dialog: describe *all* dirty paths (the stash takes
   * everything), returning the draft for the dialog's fields. Shares the
   * commit flow's config guard, busy flag and cancel channel.
   */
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

  /**
   * ✨ on an existing stash: ask the agent to describe that entry's stored
   * diff, then — after a preview confirm — rewrite the entry's message in
   * place. Cancel or a failed confirm leaves the stash untouched.
   */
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
    void this.runGit(async () => {
      await call(pop ? 'popStash' : 'applyStash', repo.path, entry.index)
    }, pop ? 'stash-pop' : 'stash-apply').then(() => void this.refreshStashes())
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
          }, 'stash-drop').then(() => void this.refreshStashes())
        }
      }
    })
  }

  // ------------------------------------------------------ dialogs/settings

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

  // ------------------------------------------------------------------ updates

  /** Last pushed phase — toasts fire on transitions, not on repeats of a
   *  phase a re-check can push again (checking → … → checking → …). */
  private lastUpdatePhase: UpdateState['phase'] | null = null

  /** Mirror main's push and speak only for the moments that matter:
   *  a found update (download note, or the page link for builds that
   *  can't self-apply or releases that never authenticated) and a
   *  finished download. Errors and up-to-date answers come from the manual
   *  call itself, so the silent startup pass never nags. */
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
        // The page-only tier prompts too — it's the same "an update waits
        // on you" state, only without a self-update button.
        this.raiseAttention(
          updateAvailableAttention(state.version ?? null, () => {
            void call('openExternal', state.releaseUrl)
          })
        )
      }
    }
  }

  /** The approval gate for the full-update tier: nothing downloads until
   *  the user says yes here — the app never fetches an installer
   *  unprompted. Shared by the background push and manual checks (whose
   *  phase dedupe would otherwise swallow a re-prompt after a dismiss). */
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

  /** Kick off the user-approved installer download (full-update tier).
   *  Progress and the ready prompt arrive on the update-state push. */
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

  /** Help → "Check for updates…" and the About dialog's button. When an
   *  update already sits downloaded the honest next step is the restart
   *  question, not another round-trip. */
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
      // 'available': re-prompt through the same gate. The background push
      // usually fires first, but if the user dismissed the earlier prompt
      // the phase dedupe would swallow the re-broadcast — saying nothing
      // here would leave a manual check unanswered on self-update builds.
      if (res.status === 'available') {
        const pushed = this.state.update
        if (pushed !== null && pushed.phase === 'available') {
          if (pushed.canInstall && pushed.authenticated === true) this.promptAvailableUpdate(pushed)
          // The page-only / unauthenticated tier already toasted via applyUpdatePush.
        }
      }
    } catch (err) {
      this.toast('error', err instanceof Error ? err.message : String(err))
    }
  }

  /** Hand off to the downloaded installer. In practice the app quits
   *  before the promise answers; a refusal (no download, portable build)
   *  lands as the actionable toast. */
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

  // ------------------------------------------------------------- attention

  /**
   * Raise the centered needs-attention prompt. A notice never stomps an
   * open conflicts dialog — a paused repo blocks the desk, and its notice
   * still reads in the corner — while a conflicts prompt does replace a
   * standing notice (it is the louder truth) and refreshes its own file
   * list.
   */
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

  /**
   * Defer the prompt. The state behind it does not go away — the desk,
   * banner and status bar keep showing it — so this only records that the
   * current conflicted set must not re-ask until it changes.
   */
  dismissAttention(): void {
    const current = this.state.attention
    if (current !== null && current.kind === 'conflicts' && this.state.status !== null) {
      this.attentionDismissedSig = conflictSignature(conflictedPaths(this.state.status))
    }
    this.attentionCause = null
    this.update({ attention: null })
  }

  /** Retire exactly one notice kind when its state resolves (a landing
   *  push clears the rejected-push prompt); anything else on screen stays. */
  clearAttentionIf(id: AttentionNoticeId): void {
    const current = this.state.attention
    if (current !== null && current.kind === 'notice' && current.id === id) {
      this.update({ attention: null })
    }
  }

  /**
   * The conflicts prompt's single funnel: every path that discovers a newly
   * conflicted worktree ends here. A prompt already on screen keeps its
   * caption — a second pass must not overwrite the cause line with a bare
   * workflow title — while a standing notice yields to it. `force` re-asks
   * even a set the visitor dismissed with Later: the Pull or Merge they just
   * ran, and the conflicts it produced, is news however the last episode
   * ended.
   */
  private maybeRaiseConflicts(status: RepositoryStatus, force: boolean): void {
    if (status.conflictCount === 0) {
      this.attentionCause = null
      return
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
      const settings = await call('saveSettings', patch)
      this.update({ settings })
      // A new cadence (or Off) takes effect on Save, not on the next launch.
      this.restartAutoFetchTimer()
      this.applyTheme(settings.theme)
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

  private async runGit(
    fn: () => Promise<void>,
    busyKey: string
  ): Promise<boolean> {
    this.update({ busy: busyKey })
    try {
      await fn()
      this.update({ busy: null })
      await this.refresh()
      return true
    } catch (err) {
      this.update({ busy: null })
      const message = err instanceof Error ? err.message : String(err)
      // A failure that paused the worktree on conflicts — a revert or
      // cherry-pick stopping mid-way, a rebase continue hitting the next
      // commit — reports through the conflicts dialog instead of the raw
      // git text. Unlike the happy path, this refresh is deliberate: a
      // failed operation may well have changed the repository state, which
      // is exactly the case being judged here.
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

const StoreContext = createContext(store)

export function useStoreState(): AppState {
  return useSyncExternalStore(store.subscribe, store.getSnapshot)
}

export function useStore(): AppStore {
  return useContext(StoreContext)
}
