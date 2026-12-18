import type { JSX } from 'react'
import type { CSSProperties } from 'react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Header } from './components/Header'
import { TitleBar } from './components/TitleBar'
import {
  ChangesQueue,
  CommitTray,
  ConflictsQueue,
  HistoryQueue,
  OutboxQueue,
  ResolveHelp,
  StashDetail,
  StashQueue
} from './components/ChangesSidebar'
import { ScriptsDetail, ScriptsQueue } from './components/ScriptsSidebar'
import { ShellScriptsDetail, ShellScriptsQueue } from './components/ShellScriptsSidebar'
import { ChatView } from './components/ChatView'
import { BranchesView } from './components/BranchesView'
import { DiffView } from './components/DiffView'
import { HistoryView } from './components/HistoryView'
import { ResizeHandle } from './components/ResizeHandle'
import {
  QUEUE_RANGE,
  TRAY_RANGE,
  TERMINAL_RANGE
} from './widths'
import { TerminalPanel } from './components/TerminalPanel'
import { Toasts } from './components/Toasts'
import { AttentionDialog } from './components/AttentionDialog'
import {
  AboutDialog,
  AiMergeDialog,
  CloneDialog,
  ConfirmDialog,
  ForkDialog,
  MergeBranchDialog,
  NewBranchDialog,
  NewRepositoryDialog,
  RenameBranchDialog,
  SettingsDialog,
  StashDialog
} from './components/Dialogs'
import {
  CheckoutCommitDialog,
  CompareDialog,
  CreateTagDialog,
  DeleteTagDialog,
  RebaseDialog,
  ReorderCommitsDialog,
  ResetToCommitDialog,
  SquashCommitsDialog,
  SquashMergeDialog,
  WorktreesDialog
} from './components/OperationDialogs'
import {
  ChecksDialog,
  IssueDetailDialog,
  IssuesDialog,
  PullRequestsDialog,
  PullRequestsView,
  RulesetsDialog,
  SecretAlertsDialog,
  SecretScanPushDialog
} from './components/GitHubDialogs'
import { CoAuthorDialog } from './components/CoAuthorDialog'
import { OpenWithDialog } from './components/OpenWithDialog'
import { ShortcutsDialog } from './components/ShortcutsDialog'
import {
  HookFailedDialog,
  RepositorySettingsDialog
} from './components/RepositorySettingsDialog'
import {
  AcknowledgementsDialog,
  TermsDialog,
  ThankYouDialog
} from './components/FirstRunDialogs'
import {
  GenericAuthDialog,
  GitMissingDialog,
  ReflogDialog,
  CertTrustDialog,
  LfsMissingDialog,
  CopilotAppNotFoundDialog,
  CheckoutStrategyDialog,
  StashApplyBlockedDialog
} from './components/GitDialogs'
import { SubmodulesDialog } from './components/SubmodulesDialog'
import { RepoManagerDialog } from './components/RepoManagerDialog'
import { EmptyState } from './components/EmptyState'
import { useStore, useStoreState } from './store'
import type { AppState, DeskView } from './store'
import { commits } from './divergence'
import { outboxEarned } from './progressive'

interface DeskTab {
  readonly id: DeskView
  readonly label: string
}

function visibleDeskTabs(state: AppState): ReadonlyArray<DeskTab> {
  const tabs: DeskTab[] = [
    { id: 'review', label: 'Review' },
    { id: 'history', label: 'History' },
    { id: 'chat', label: 'Chat' },
    { id: 'pulls', label: 'Pulls' },
    { id: 'branches', label: 'Branches' }
  ]
  if (
    outboxEarned(state.status, state.remoteUrl !== null) ||
    state.view === 'outbox'
  ) {
    tabs.push({ id: 'outbox', label: 'Outbox' })
  }
  const conflicts = state.status?.conflictCount ?? 0
  const wf = state.status?.inProgress
  const workflowActive =
    wf !== undefined && (wf.merge || wf.rebase || wf.cherryPick || wf.revert)
  if (conflicts > 0 || workflowActive) {
    tabs.push({ id: 'conflicts', label: 'Conflicts' })
  }
  if (state.stashes.length > 0 || state.view === 'stash') {
    tabs.push({ id: 'stash', label: 'Stash' })
  }
  if (
    (state.packageScripts?.scripts.length ?? 0) > 0 ||
    (state.packageScripts?.error ?? null) !== null ||
    (state.packageScripts?.install ?? 'none') !== 'none'
  ) {
    tabs.push({ id: 'scripts', label: 'Scripts' })
  }
  if (
    (state.shellScripts?.scripts.length ?? 0) > 0 ||
    (state.shellScripts?.error ?? null) !== null
  ) {
    tabs.push({ id: 'shell', label: 'Shell' })
  }
  return tabs
}

export function App(): JSX.Element {
  const state = useStoreState()
  const store = useStore()
  useEffect(() => {
    void store.init()
  }, [store])
  useEffect(() => {
    void store.recomputeScope()
  }, [store, state.selectedRepo, state.status, state.drafts])

  useEffect(() => {
    const onDragOver = (e: DragEvent): void => {
      e.preventDefault()
    }
    const onDrop = (e: DragEvent): void => {
      e.preventDefault()
      const paths: string[] = []
      const items = e.dataTransfer?.items
      if (items !== undefined) {
        for (const item of Array.from(items)) {
          if (item.kind !== 'file') continue
          const file = item.getAsFile() as (File & { path?: string }) | null
          if (
            file !== null &&
            typeof file.path === 'string' &&
            file.path.length > 0
          ) {
            paths.push(file.path)
          }
        }
      }
      if (paths.length > 0) void store.addDroppedPaths(paths)
    }
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('drop', onDrop)
    }
  }, [store])

  const queueWidth = state.queueWidth
  const trayWidth = state.trayWidth
  const terminalHeight = state.terminalHeight
  const appStyle = useMemo(
    () =>
      (terminalHeight !== null
        ? { '--term-h': `${terminalHeight}px` }
        : {}) as CSSProperties,
    [terminalHeight]
  )
  const workStyle = useMemo(
    () =>
      ({
        ...(queueWidth !== null ? { '--queue-w': `${queueWidth}px` } : {}),
        ...(trayWidth !== null ? { '--tray-w': `${trayWidth}px` } : {})
      }) as CSSProperties,
    [queueWidth, trayWidth]
  )

  const deskTabs = useMemo(
    () => visibleDeskTabs(state),
    [state.status, state.stashes, state.packageScripts, state.shellScripts, state.commits, state.remoteUrl]
  )
  useEffect(() => {
    if (!deskTabs.some(t => t.id === state.view)) store.setView('review')
  }, [deskTabs, state.view, store])

  if (state.selectedRepo === null) {
    return (
      <div className="app" data-view="empty">
        <TitleBar />
        <Header />
        <EmptyState />
        <Toasts />
        <SettingsDialog />
        <RepoManagerDialog />
        <CloneDialog />
        <ForkDialog />
        <NewRepositoryDialog />
        <NewBranchDialog />
        <MergeBranchDialog />
        <RenameBranchDialog />
        <StashDialog />
        <AboutDialog />
        <AttentionDialog />
        <ConfirmDialog />
        <AiMergeDialog />
        <ShortcutsDialog />
        <AcknowledgementsDialog />
        <GitMissingDialog />
        <TermsDialog />
      </div>
    )
  }

  const view = state.view
  const conflictCount = state.status?.conflictCount ?? 0
  const showQueue =
    view === 'review' ||
    view === 'history' ||
    view === 'outbox' ||
    view === 'conflicts' ||
    view === 'stash' ||
    view === 'scripts' ||
    view === 'shell'

  return (
    <div className="app" data-view={view} style={appStyle}>
      <TitleBar />
      <Header />
      {state.initError !== null && (
        <div className="app-banner error">
          <strong>Aspen could not start correctly.</strong> {state.initError}{' '}
          <button className="mini" onClick={() => void store.init()}>
            Retry
          </button>
        </div>
      )}
      <SegmentedSwitch />
      <div className="body work-area" style={workStyle}>
        {showQueue && (
        <aside className="queue-col pane-enter" key={`queue-${view}`}>
          {view === 'review' && <ChangesQueue />}
          {view === 'history' && <HistoryQueue />}
          {view === 'outbox' && <OutboxQueue />}
          {view === 'conflicts' && <ConflictsQueue />}
          {view === 'stash' && <StashQueue />}
          {view === 'scripts' && <ScriptsQueue />}
          {view === 'shell' && <ShellScriptsQueue />}
        </aside>
      )}
      {showQueue && (
        <ResizeHandle
          side="prev"
          range={QUEUE_RANGE}
          label="Queue width"
          cssVar="--queue-w"
          width={state.queueWidth}
          onCommit={store.setQueueWidth}
          onActivate={() => store.setActiveResizable('queue')}
        />
      )}
        <main
          className="main-pane pane-enter"
          id="desk-panel"
          key={view}
          role="tabpanel"
          aria-labelledby={`desk-tab-${view}`}
        >
          {view === 'review' && (
            <DiffView
              diff={state.selectedFileDiff}
              title={state.selectedFilePath}
              error={state.selectedFileError}
              preview={state.selectedFilePreview}
              oldPreview={state.selectedFileOldPreview}
              checks={state.fileChecks}
              findSignal={state.findSignal}
              tabSize={state.settings?.diffTabSize ?? 4}
              onRetry={
                state.selectedFilePath !== null
                  ? () => void store.selectFile(state.selectedFilePath!)
                  : undefined
              }
              onOpenFile={
                state.selectedFilePath !== null
                  ? () => void store.openFile(state.selectedFilePath!)
                  : undefined
              }
              emptyTitle="Select a changed file"
              emptyHint="Pick a file from the list to see what changed before committing."
              onStageSelected={patch =>
                void store.stageSelectedLines(patch)
              }
            />
          )}
          {view === 'conflicts' && (
            <DiffView
              diff={state.selectedFileDiff}
              title={state.selectedFilePath}
              error={state.selectedFileError}
              preview={state.selectedFilePreview}
              oldPreview={state.selectedFileOldPreview}
              checks={state.fileChecks}
              findSignal={state.findSignal}
              tabSize={state.settings?.diffTabSize ?? 4}
              onRetry={
                state.selectedFilePath !== null
                  ? () => void store.selectFile(state.selectedFilePath!)
                  : undefined
              }
              onOpenFile={
                state.selectedFilePath !== null
                  ? () => void store.openFile(state.selectedFilePath!)
                  : undefined
              }
              emptyTitle={conflictCount === 0 ? 'Nothing is conflicted' : 'Select a conflicted file'}
              emptyHint={
                conflictCount === 0
                  ? 'Nothing is waiting to be resolved. Back to Review to commit when you are ready.'
                  : 'Pick a conflicted file to see the conflict markers as they sit on disk.'
              }
            />
          )}
          {(view === 'history' || view === 'outbox') && <HistoryView />}
          {view === 'stash' && <StashDetail />}
          {view === 'scripts' && <ScriptsDetail />}
          {view === 'shell' && <ShellScriptsDetail />}
          {view === 'chat' && <ChatView />}
          {view === 'pulls' && <PullRequestsView />}
          {view === 'branches' && <BranchesView />}
        </main>
        {view === 'review' && (
          <>
            <ResizeHandle
              side="next"
              range={TRAY_RANGE}
              label="Commit tray width"
              cssVar="--tray-w"
              width={state.trayWidth}
              onCommit={store.setTrayWidth}
              onActivate={() => store.setActiveResizable('tray')}
            />
            <aside className="commit-tray" aria-label="Commit tray">
              <CommitTray />
            </aside>
          </>
        )}
        {view === 'conflicts' && (
          <>
            <ResizeHandle
              side="next"
              range={TRAY_RANGE}
              label="Commit tray width"
              cssVar="--tray-w"
              width={state.trayWidth}
              onCommit={store.setTrayWidth}
              onActivate={() => store.setActiveResizable('tray')}
            />
            <aside className="commit-tray" aria-label="Conflict guidance">
              <ResolveHelp />
            </aside>
          </>
        )}
      </div>
      {state.terminals[state.selectedRepo.id]?.open === true && (
        <>
          <ResizeHandle
            side="next"
            direction="vertical"
            range={TERMINAL_RANGE}
            label="Terminal height"
            cssVar="--term-h"
            width={state.terminalHeight}
            onCommit={store.setTerminalHeight}
            onActivate={() => store.setActiveResizable('terminal')}
          />
          <TerminalPanel
            key={state.selectedRepo.id}
            repoId={state.selectedRepo.id}
            repoPath={state.selectedRepo.path}
            repoName={state.selectedRepo.name}
            run={state.terminalRun}
            onRunConsumed={() => store.clearTerminalRun()}
          />
        </>
      )}
      <StatusBar />
      <BusyOverlay />
      <Toasts />
      <SettingsDialog />
      <RepoManagerDialog />
      <CloneDialog />
      <ForkDialog />
      <NewRepositoryDialog />
      <NewBranchDialog />
      <MergeBranchDialog />
      <SquashMergeDialog />
      <RebaseDialog />
      <CreateTagDialog />
      <DeleteTagDialog />
      <ResetToCommitDialog />
      <CheckoutCommitDialog />
      <SquashCommitsDialog />
      <ReorderCommitsDialog />
      <CompareDialog />
      <WorktreesDialog />
      <PullRequestsDialog />
      <IssuesDialog />
      <IssueDetailDialog />
      <SecretAlertsDialog />
      <RulesetsDialog />
      <ChecksDialog />
      <SecretScanPushDialog />
      <CoAuthorDialog />
      <OpenWithDialog />
      <ShortcutsDialog />
      <RepositorySettingsDialog />
      <HookFailedDialog />
      <TermsDialog />
      <AcknowledgementsDialog />
      <GitMissingDialog />
      <GenericAuthDialog />
      <ReflogDialog />
      <CertTrustDialog />
      <LfsMissingDialog />
      <SubmodulesDialog />
      <CopilotAppNotFoundDialog />
      <CheckoutStrategyDialog />
      <StashApplyBlockedDialog />
      <ThankYouDialog />
      <RenameBranchDialog />
      <StashDialog />
      <AboutDialog />
      <AttentionDialog />
      <ConfirmDialog />
      <AiMergeDialog />
    </div>
  )
}

function SegmentedSwitch(): JSX.Element {
  const state = useStoreState()
  const store = useStore()
  const tabsRef = useRef<HTMLDivElement | null>(null)
  const [indicator, setIndicator] = useState<{ x: number; w: number } | null>(null)

  const conflicts = state.status?.conflictCount ?? 0
  const files = state.status?.files.length ?? 0
  const stashes = state.stashes.length
  const scripts = state.packageScripts?.scripts.length ?? 0
  const shellScripts = state.shellScripts?.scripts.length ?? 0
  const outgoing =
    state.status?.upstream === undefined ? 0 : (state.status?.ahead ?? 0)

  const measure = (): void => {
    const nav = tabsRef.current
    const active = nav?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
    if (!nav || !active) {
      setIndicator(null)
      return
    }
    setIndicator({ x: active.offsetLeft, w: active.offsetWidth })
  }

  useLayoutEffect(() => {
    measure()
  }, [state.view, files, conflicts, stashes, scripts, shellScripts, outgoing])

  useEffect(() => {
    const nav = tabsRef.current
    if (nav === null || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => measure())
    observer.observe(nav)
    return () => observer.disconnect()
  }, [])

  const goTo = (next: DeskView): void => {
    store.setView(next)
  }

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    e.preventDefault()
    const order = visibleDeskTabs(state).map(t => t.id)
    const at = order.indexOf(state.view)
    const next =
      order[
        (at + (e.key === 'ArrowRight' ? 1 : order.length - 1)) % order.length
      ]
    if (next === undefined) return
    goTo(next)
    const tabId = next
    requestAnimationFrame(() => {
      tabsRef.current
        ?.querySelector<HTMLButtonElement>(`#desk-tab-${tabId}`)
        ?.focus()
    })
  }

  return (
    <nav className="desk-switch" ref={tabsRef} onKeyDown={onKeyDown} aria-label="Desk view">
      <span
        aria-hidden="true"
        className={`desk-indicator${indicator === null ? '' : ' shown'}`}
        style={
          {
            '--tab-x': `${indicator?.x ?? 0}px`,
            '--tab-w': `${indicator?.w ?? 0}px`
          } as CSSProperties
        }
      />
      {visibleDeskTabs(state).map(tab => {
        const active = state.view === tab.id
        const count =
          tab.id === 'review'
            ? files
            : tab.id === 'outbox'
              ? outgoing
              : tab.id === 'conflicts'
                ? conflicts
                : tab.id === 'stash'
                  ? stashes
                  : tab.id === 'scripts'
                    ? scripts
                    : tab.id === 'shell'
                      ? shellScripts
                      : 0
        return (
          <button
            key={tab.id}
            id={`desk-tab-${tab.id}`}
            role="tab"
            aria-selected={active}
            aria-controls="desk-panel"
            tabIndex={active ? 0 : -1}
            className={`desk-tab${active ? ' active' : ''}${
              tab.id === 'conflicts' && count > 0 ? ' danger' : ''
            }`}
            onClick={() => goTo(tab.id)}
            title={
              tab.id === 'review'
                ? 'Review and commit your changes'
                : tab.id === 'history'
                  ? 'Browse the commit history'
                  : tab.id === 'outbox'
                    ? outgoing > 0
                      ? `The ${commits(outgoing)} waiting to be pushed — undo any of them back to Review`
                      : 'The commits waiting to be pushed'
                    : tab.id === 'conflicts'
                      ? conflicts > 0
                        ? `${conflicts} file${conflicts === 1 ? '' : 's'} waiting to be resolved`
                        : 'No conflicts right now'
                      : tab.id === 'stash'
                        ? 'Restore previously stashed changes'
                        : tab.id === 'shell'
                          ? "Run this repository's shell scripts (.sh, .bat, .cmd)"
                          : 'Run this project\u2019s package.json scripts'
            }
          >
            {tab.label}
            {count > 0 && (
              <span className={`tab-badge${tab.id === 'conflicts' ? ' danger' : ''}`}>
                {count}
              </span>
            )}
          </button>
        )
      })}
    </nav>
  )
}

const BUSY_LABELS: Record<string, string> = {
  checkout: 'Switching branches…',
  commit: 'Committing…',
  amend: 'Amending…',
  undo: 'Undoing commit…',
  revert: 'Reverting…',
  'cherry-pick': 'Cherry-picking…',
  clone: 'Cloning…',
  fetch: 'Fetching…',
  pull: 'Pulling…',
  push: 'Pushing…',
  stage: 'Staging…',
  unstage: 'Unstaging…',
  discard: 'Discarding changes…',
  resolve: 'Resolving conflict…',
  continue: 'Continuing operation…',
  abort: 'Aborting operation…',
  merge: 'Merging…',
  stash: 'Stashing changes…',
  'stash-apply': 'Applying stash…',
  'stash-pop': 'Popping stash…',
  'stash-drop': 'Dropping stash…',
  'stash-set-message': 'Updating stash message…',
  reveal: 'Revealing in Explorer…',
  open: 'Opening…',
  copy: 'Copying…',
  ignore: 'Updating .gitignore…',
  remote: 'Saving remote…',
  'delete-remote': 'Deleting remote branch…'
}

function busyLabel(busy: string): string {
  return BUSY_LABELS[busy] ?? `${busy}…`
}

function BusyOverlay(): JSX.Element | null {
  const state = useStoreState()
  const active = state.busy === 'checkout'
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!active) {
      setVisible(false)
      return
    }
    const t = setTimeout(() => setVisible(true), 160)
    return () => clearTimeout(t)
  }, [active])
  if (!visible) return null
  return (
    <div className="busy-overlay" aria-busy="true">
      <div className="busy-card" role="status">
        <span className="spinner" />
        <span>{busyLabel('checkout')}</span>
      </div>
    </div>
  )
}

function clockTime(ms: number): string {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function StatusBar(): JSX.Element | null {
  const state = useStoreState()
  const { status, selectedRepo } = state
  if (selectedRepo === null) return null
  const dirty = status?.files.length ?? 0
  const conflicts = status?.conflictCount ?? 0
  return (
    <footer className="status-bar">
      <span className="status-item" title={selectedRepo.path}>
        {selectedRepo.name}
      </span>
      <span className="status-item">
        {dirty === 0
          ? 'Clean'
          : `${dirty} changed file${dirty === 1 ? '' : 's'}`}
        {conflicts > 0 && ` · ${conflicts} conflicted`}
      </span>
      {state.stashes.length > 0 && (
        <span className="status-item" title="Stashed changes">
          {state.stashes.length} stashed
        </span>
      )}
      {state.busy !== null && (
        <span className="status-item busy">{busyLabel(state.busy)}</span>
      )}
      {state.aiBusy && (
        <span className="status-item busy ai">Writing commit message…</span>
      )}
      <span className="status-item right">
        {state.lastRefreshedAt !== null && (
          <span title="Last refreshed">updated {clockTime(state.lastRefreshedAt)} · </span>
        )}
        Aspen
      </span>
    </footer>
  )
}
