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
import { DiffView } from './components/DiffView'
import { HistoryView } from './components/HistoryView'
import { ResizeHandle } from './components/ResizeHandle'
import type { WidthRange } from './components/ResizeHandle'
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

/**
 * The desk switch shows the tabs that have something to say. Review and
 * History are the desk's two permanent modes; Conflicts appears the moment
 * anything waits to be resolved (or an operation is mid-flight), and Stash
 * appears when there is a stash to restore. Power is not hidden — Resolve
 * and the stash toolbar verbs create the tabs by acting — but a newcomer
 * never has to wonder what two always-empty advanced desks are for.
 */
function visibleDeskTabs(state: AppState): ReadonlyArray<DeskTab> {
  const tabs: DeskTab[] = [
    { id: 'review', label: 'Review' },
    { id: 'history', label: 'History' }
  ]
  // Outbox earns its tab the way Conflicts and Stash do — by there being
  // something in it: commits the branch owes a remote. See outboxEarned.
  if (
    outboxEarned(state.status, state.remoteUrl !== null)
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
  if (state.stashes.length > 0) {
    tabs.push({ id: 'stash', label: 'Stash' })
  }
  // A plain npm/pnpm/yarn/bun project earns its desk tab the same way a
  // stash does by existing: when there is something to run — or something
  // to explain (a malformed/unreadable package.json must not make the
  // desk silently vanish; ScriptsQueue renders the reason + retry).
  if (
    (state.packageScripts?.scripts.length ?? 0) > 0 ||
    (state.packageScripts?.error ?? null) !== null
  ) {
    tabs.push({ id: 'scripts', label: 'Scripts' })
  }
  return tabs
}

/* The docked panels are drag-resizable within these bounds; `def` is the
   DESIGN.md measure the responsive defaults fall back to. */
const QUEUE_KEY = 'aspen.layout.queueWidth'
const TRAY_KEY = 'aspen.layout.trayWidth'
const TERMINAL_KEY = 'aspen.layout.terminalHeight'
const QUEUE_RANGE: WidthRange = { min: 220, max: 480, def: 340 }
const TRAY_RANGE: WidthRange = { min: 220, max: 420, def: 300 }
const TERMINAL_RANGE: WidthRange = { min: 120, max: 600, def: 260 }

function readStoredWidth(key: string, range: WidthRange): number | null {
  try {
    const raw = localStorage.getItem(key)
    if (raw === null) return null
    const value = Number(raw)
    if (!Number.isFinite(value)) return null
    return Math.min(range.max, Math.max(range.min, Math.round(value)))
  } catch {
    return null
  }
}

function writeStoredWidth(key: string, value: number | null): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, String(value))
  } catch {
    // Storage unavailable — the width just lives for this session.
  }
}

export function App(): JSX.Element {
  const state = useStoreState()
  const store = useStore()
  useEffect(() => {
    void store.init()
  }, [store])
  // Keep the tray's scope line honest: recompute +A −D whenever the checked
  // set or the underlying status changes.
  useEffect(() => {
    void store.recomputeScope()
  }, [store, state.selectedRepo, state.status, state.drafts])

  // Dragged panel widths. The live drag writes the variable straight on the
  // work area (see ResizeHandle); React only holds the committed value so it
  // survives view switches and restarts. The style object is memoised so a
  // mid-drag re-render cannot wipe the handle's direct writes.
  const [queueWidth, setQueueWidth] = useState<number | null>(() =>
    readStoredWidth(QUEUE_KEY, QUEUE_RANGE)
  )
  const [trayWidth, setTrayWidth] = useState<number | null>(() =>
    readStoredWidth(TRAY_KEY, TRAY_RANGE)
  )
  const [terminalHeight, setTerminalHeight] = useState<number | null>(() =>
    readStoredWidth(TERMINAL_KEY, TERMINAL_RANGE)
  )
  // The terminal's height variable lives on .app (the column the panel sits
  // in), the queue/tray widths on .work-area (the row they partition) — two
  // style objects, same write-through-during-drag rule.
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
  const commitQueueWidth = (value: number | null): void => {
    setQueueWidth(value)
    writeStoredWidth(QUEUE_KEY, value)
  }
  const commitTrayWidth = (value: number | null): void => {
    setTrayWidth(value)
    writeStoredWidth(TRAY_KEY, value)
  }
  const commitTerminalHeight = (value: number | null): void => {
    setTerminalHeight(value)
    writeStoredWidth(TERMINAL_KEY, value)
  }

  // Progressive desks: when the tab a visitor sits on loses its reason to
  // exist — the last conflict resolved, the last stash restored — the desk
  // returns to Review instead of stranding them on a retired tab.
  const deskTabs = useMemo(
    () => visibleDeskTabs(state),
    [state.status, state.stashes, state.packageScripts, state.commits, state.remoteUrl]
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
        {/* Every dialog paints on the same overlay z-index, so this mount
            order *is* the stacking order: Preferences sits under the dialogs
            that can open it to sign in, and the repository manager under the
            clone/create dialogs it hands off to. Confirmations and the merge
            agent stay on top of everything. */}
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
      </div>
    )
  }

  const view = state.view
  const conflictCount = state.status?.conflictCount ?? 0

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
        <aside className="queue-col pane-enter" key={`queue-${view}`}>
          {view === 'review' && <ChangesQueue />}
          {view === 'history' && <HistoryQueue />}
          {view === 'outbox' && <OutboxQueue />}
          {view === 'conflicts' && <ConflictsQueue />}
          {view === 'stash' && <StashQueue />}
          {view === 'scripts' && <ScriptsQueue />}
        </aside>
        <ResizeHandle
          side="prev"
          range={QUEUE_RANGE}
          label="Queue width"
          cssVar="--queue-w"
          width={queueWidth}
          onCommit={commitQueueWidth}
        />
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
            />
          )}
          {view === 'conflicts' && (
            <DiffView
              diff={state.selectedFileDiff}
              title={state.selectedFilePath}
              error={state.selectedFileError}
              preview={state.selectedFilePreview}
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
        </main>
        {view === 'review' && (
          <>
            <ResizeHandle
              side="next"
              range={TRAY_RANGE}
              label="Commit tray width"
              cssVar="--tray-w"
              width={trayWidth}
              onCommit={commitTrayWidth}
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
              width={trayWidth}
              onCommit={commitTrayWidth}
            />
            <aside className="commit-tray" aria-label="Conflict guidance">
              <ResolveHelp />
            </aside>
          </>
        )}
      </div>
      {state.terminals[state.selectedRepo.id]?.open === true && (
        <>
          {/* The handle precedes the panel and drags its height — the
              side="next" sign logic reads identically on the vertical axis:
              pulling the divider up grows the dock. */}
          <ResizeHandle
            side="next"
            direction="vertical"
            range={TERMINAL_RANGE}
            label="Terminal height"
            cssVar="--term-h"
            width={terminalHeight}
            onCommit={commitTerminalHeight}
          />
          {/* Keyed by repo: switching repositories unmounts the panel, but the
              sessions stay alive in main keyed by (repo, tab slot), so the
              shells of the old folder keep running and this panel re-attaches
              to them when the user comes back. Only an explicit per-tab ×
              ends a session. */}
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
      <RenameBranchDialog />
      <StashDialog />
      <AboutDialog />
      <AttentionDialog />
      <ConfirmDialog />
      <AiMergeDialog />
    </div>
  )
}

/** The four-way switch under the command strip; arrow keys move between tabs. */
function SegmentedSwitch(): JSX.Element {
  const state = useStoreState()
  const store = useStore()
  const tabsRef = useRef<HTMLDivElement | null>(null)
  // The active tab's box, measured from the DOM so the indicator follows the
  // real label widths (badges change them) instead of a guessed layout.
  const [indicator, setIndicator] = useState<{ x: number; w: number } | null>(null)

  const conflicts = state.status?.conflictCount ?? 0
  const files = state.status?.files.length ?? 0
  const stashes = state.stashes.length
  const scripts = state.packageScripts?.scripts.length ?? 0
  // The History tab wears the queue behind Push. Only a branch with a live
  // upstream has a count to wear: unpublished work has no ahead number for git
  // to stand behind, and the strip's route readout already says `not
  // published` for that. A detached HEAD has no route at all.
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

  // Re-measure when the active tab changes and whenever a count badge appears
  // or disappears, since that changes the label's width.
  useLayoutEffect(() => {
    measure()
  }, [state.view, files, conflicts, stashes, scripts, outgoing])

  useEffect(() => {
    const nav = tabsRef.current
    if (nav === null || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => measure())
    observer.observe(nav)
    return () => observer.disconnect()
  }, [])

  /** Move the desk. The swap has one animation: the keyed pane fade. */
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
    goTo(next)
    // Keep focus on the newly active tab when the switch itself has focus.
    const active = tabsRef.current?.querySelector<HTMLButtonElement>(
      '[role="tab"][aria-selected="true"]'
    )
    if (document.activeElement instanceof HTMLButtonElement) active?.focus()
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

/**
 * The blocking scrim for a branch switch. Checkout is the one verb that
 * rewrites every tracked file under the desk: until the post-switch status
 * re-read lands, the change queue still holds the old branch's files, and any
 * click in that window acts on half-true state. This overlay covers the desk
 * for exactly that span — the store keeps `busy` set through the re-read —
 * and gates its own mount so a fast checkout on a small repo never flashes.
 * It sits under the dialog layer on purpose: an error toast or a conflict
 * prompt raised by the switch still lands on top of it.
 */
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
