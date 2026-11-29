import type { JSX } from 'react'
import { useState } from 'react'
import type { FileStatus, IgnoreRequest } from '../../../shared/models'
import { workflowKindOf } from '../attention'
import { useStore, useStoreState, type AppState } from '../store'
import { relativeTime } from '../time'
import {
  ContextMenu,
  menuStateFromEvent,
  type ContextMenuItem,
  type ContextMenuState
} from './ContextMenu'
import { ConfettiBurst, useCelebration } from './Celebration'
import { useJustArmed } from '../motion'
import { showStagedBadges, unpushedStory } from '../progressive'
import { DivergenceChips, UpstreamGoneChip } from './BranchBadges'
import { commits, divergenceSentence, unpushedMarkTitle } from '../divergence'

function matches(path: string, filter: string): boolean {
  const needle = filter.trim().toLowerCase()
  return needle.length === 0 || path.toLowerCase().includes(needle)
}

/** Case-insensitive path filter for the review queue, incl. rename sources. */
function fileMatches(file: FileStatus, filter: string): boolean {
  return (
    matches(file.path, filter) ||
    (file.oldPath !== undefined && matches(file.oldPath, filter))
  )
}

// ------------------------------------------------------------- ignore menu

interface PathParts {
  /** Repo-relative parent dir without trailing slash; '' at the root. */
  readonly dir: string
  readonly name: string
  /** Extension glob body, or null for dot-files / extension-less names. */
  readonly ext: string | null
}

function pathParts(path: string): PathParts {
  const cut = path.lastIndexOf('/')
  const dir = cut === -1 ? '' : path.slice(0, cut)
  const name = path.slice(cut + 1)
  const dot = name.lastIndexOf('.')
  const ext = dot <= 0 || dot === name.length - 1 ? null : name.slice(dot + 1)
  return { dir, name, ext }
}

/**
 * GitHub Desktop's ignore actions, deepened: exact file, name or extension
 * anywhere, the containing/root folder (whole subtree or direct contents
 * only), and the extension scoped to the folder at a bounded depth.
 */
function ignoreSubmenu(
  file: FileStatus,
  store: ReturnType<typeof useStore>,
  hasUntracked: boolean
): ContextMenuItem[] {
  const { dir, name, ext } = pathParts(file.path)
  const items: ContextMenuItem[] = [
    {
      label: 'This file',
      title: `Append \`${file.path}\` to .gitignore`,
      onSelect: () => void store.ignoreFile(file.path, { mode: 'file' })
    },
    {
      label: `“${name}” at any depth`,
      title: `Append \`${name}\` to .gitignore (matches in every folder)`,
      onSelect: () => void store.ignoreFile(file.path, { mode: 'name' })
    }
  ]
  const ignore = (request: IgnoreRequest): (() => void) => (): void =>
    void store.ignoreFile(file.path, request)
  if (ext !== null) {
    items.push({
      label: `Extension “*.${ext}” anywhere`,
      title: `Append \`*.${ext}\` to .gitignore (matches in every folder)`,
      onSelect: ignore({ mode: 'extension' })
    })
  }
  if (dir.length > 0) {
    items.push(
      { label: '', separator: true },
      {
        label: `Folder “${dir}/” (everything inside)`,
        title: `Append \`${dir}/\` to .gitignore`,
        onSelect: ignore({ mode: 'folder' })
      },
      {
        label: 'Only its direct contents',
        title: `Append \`${dir}/*\` to .gitignore (subfolders themselves match too, so git stops descending into them)`,
        onSelect: ignore({ mode: 'folderDirect' })
      }
    )
    const firstSeg = dir.split('/')[0]
    if (dir.includes('/')) {
      items.push({
        label: `Root folder “${firstSeg}/”`,
        title: `Append \`${firstSeg}/\` to .gitignore (the whole top-level tree)`,
        onSelect: ignore({ mode: 'rootFolder' })
      })
    }
    if (ext !== null) {
      items.push(
        {
          label: `Extension “*.${ext}” inside “${dir}/”:`,
          heading: true,
          separatorBefore: true
        },
        {
          label: 'only this folder',
          title: `Append \`${dir}/*.${ext}\` to .gitignore`,
          onSelect: ignore({ mode: 'extensionInFolder', depth: 1 })
        },
        {
          label: '1 subfolder level down',
          title: `Append \`${dir}/*.${ext}\` and \`${dir}/*/*.${ext}\` to .gitignore`,
          onSelect: ignore({ mode: 'extensionInFolder', depth: 2 })
        },
        {
          label: '2 subfolder levels down',
          title: `Append \`${dir}/*.${ext}\` … \`${dir}/*/*/*.${ext}\` to .gitignore`,
          onSelect: ignore({ mode: 'extensionInFolder', depth: 3 })
        },
        {
          label: 'all subfolders (any depth)',
          title: `Append \`${dir}/**/*.${ext}\` to .gitignore`,
          onSelect: ignore({ mode: 'extensionInFolder', depth: 'any' })
        }
      )
    }
  }
  items.push(
    { label: '', separator: true },
    {
      label: 'All untracked files',
      title: 'Append every untracked path to .gitignore',
      disabled: !hasUntracked,
      onSelect: ignore({ mode: 'allUntracked' })
    }
  )
  return items
}

// ------------------------------------------------------------- coach banner

/**
 * The one-time three-step story of a commit, shown while the install has not
 * produced a commit yet and there is something to commit. It is a rail, not
 * a gate: dismissible, retired forever by the first commit, and switchable
 * off entirely in Preferences.
 */
function CoachBanner(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()
  if (
    state.settings?.hintsEnabled !== true ||
    state.hints.firstCommitDone ||
    state.hints.coachingDismissed
  ) {
    return null
  }
  return (
    <div className="workflow-banner coach-banner">
      <div className="coach-head">
        <strong>Committing in three steps</strong>
        <button
          className="mini"
          title="Hide this banner for good"
          onClick={() => store.dismissCoaching()}
        >
          Dismiss
        </button>
      </div>
      <ol className="coach-steps">
        <li>Check the files you want to include</li>
        <li>Write a summary — or press ✨ Generate</li>
        <li>Commit, then Push sends it to GitHub</li>
      </ol>
    </div>
  )
}

// ------------------------------------------------------------------ review

export function ChangesQueue(): JSX.Element {
  const state = useStoreState()
  const store = useStore()
  const [menu, setMenu] = useState<ContextMenuState | null>(null)

  if (state.statusError !== null) {
    return (
      <div className="sidebar-message error">
        <strong>This repository can't be read.</strong>
        <p>{state.statusError}</p>
        <p>
          <button className="mini" onClick={() => void store.refresh()}>
            Try again
          </button>
        </p>
      </div>
    )
  }
  if (state.status === null) {
    return <div className="sidebar-message">Loading…</div>
  }

  const workflow = workflowKindOf(state.status.inProgress)
  const files = state.status.files
  const shown = files.filter(f => fileMatches(f, state.deskFilter))
  const filtered = files.length > 0 && shown.length !== files.length
  const draftData = state.drafts.get(state.selectedRepo?.path ?? '')
  const allChecked =
    draftData?.checked.size === files.length && files.length > 0
  const someChecked = (draftData?.checked.size ?? 0) > 0 && !allChecked
  // Discard counts the files that still have changes, so the tooltip quotes
  // the same intersection the action will use, not the raw tick set.
  const tickedWithChanges =
    draftData === undefined
      ? 0
      : files.filter(f => draftData.checked.has(f.path)).length
  const identity = state.identity
  const needsIdentity =
    identity !== null && (identity.name === null || identity.email === null)
  // Badges appear only once the staging area actually holds something;
  // before that every row would carry an identical "unstaged" chip and the
  // include-checkbox is the whole story. See progressive.ts.
  const showBadges = showStagedBadges(state.status)

  return (
    <div className="changes-list">
      {workflow !== null && (
        <div className="workflow-banner">
          <strong>{workflowLabel(workflow, state.status.conflictCount)}</strong>
          <div className="workflow-actions">
            <button
              className="mini"
              disabled={state.busy !== null}
              onClick={() => store.continueWorkflow(workflow)}
              title="Finish the operation once every conflict is resolved"
            >
              Continue
            </button>
            <button
              className="mini"
              disabled={state.busy !== null}
              onClick={() => store.abortWorkflow(workflow)}
              title="Cancel the operation and restore the previous state"
            >
              Abort
            </button>
          </div>
        </div>
      )}

      {needsIdentity && (
        <div className="workflow-banner warning">
          <strong>Set your git author name and email to commit.</strong>
          <IdentityForm />
        </div>
      )}

      {files.length > 0 && <CoachBanner />}

      <div className="changes-toolbar">
        <label className="select-all">
          <input
            type="checkbox"
            checked={allChecked}
            ref={el => {
              if (el !== null) el.indeterminate = someChecked
            }}
            onChange={e => store.setAllChecked(e.target.checked)}
          />
          <span>Select all</span>
        </label>
        <div className="changes-toolbar-actions">
          <button
            className="mini"
            title="Stage all changes (Ctrl+Shift+X)"
            disabled={state.busy !== null}
            onClick={() => void store.stageAll()}
          >
            Stage all
          </button>
          <button
            className="mini"
            title="Unstage all changes (Ctrl+Shift+Z)"
            disabled={state.busy !== null}
            onClick={() => void store.unstageAll()}
          >
            Unstage all
          </button>
          {tickedWithChanges > 0 ? (
            <button
              className="mini"
              title={`Throw away the changes in the ${tickedWithChanges} ticked file${tickedWithChanges === 1 ? '' : 's'} — this cannot be undone`}
              disabled={state.busy !== null}
              onClick={() => store.discardSelectedChanges()}
            >
              Discard selected
            </button>
          ) : (
            <button
              className="mini"
              title="Throw away every uncommitted change — this cannot be undone"
              disabled={state.busy !== null || files.length === 0}
              onClick={() => store.discardAllChanges()}
            >
              Discard all
            </button>
          )}
          <button
            className="mini"
            title="Park these changes for later (Ctrl+Shift+S)"
            disabled={state.busy !== null || files.length === 0}
            onClick={() => store.stashAllChanges()}
          >
            Stash
          </button>
        </div>
      </div>

      {files.length === 0 && (
        <div className="sidebar-message">
          <strong>No changes</strong>
          <p>Nothing has changed since your last commit.</p>
        </div>
      )}

      {files.length > 0 && shown.length === 0 && (
        <div className="sidebar-message">
          <strong>No files match</strong>
          <p>Nothing matches "{state.deskFilter.trim()}".</p>
        </div>
      )}

      {shown.map(f => (
        <FileRow
          key={f.path}
          file={f}
          checked={draftData?.checked.has(f.path) ?? false}
          selected={state.selectedFilePath === f.path}
          showBadges={showBadges}
          onContextMenu={e => {
            e.preventDefault()
            e.stopPropagation()
            setMenu(
              menuStateFromEvent(e, [
                { label: 'Open file', onSelect: () => void store.openFile(f.path) },
                {
                  label: 'Show in Explorer',
                  onSelect: () => void store.revealFile(f.path)
                },
                {
                  label: 'Copy path',
                  separatorBefore: true,
                  onSelect: () => void store.copyText(f.path, 'Path')
                },
                {
                  label: 'Copy file name',
                  onSelect: () =>
                    void store.copyText(
                      f.path.slice(f.path.lastIndexOf('/') + 1),
                      'File name'
                    )
                },
                {
                  label: 'Ignore',
                  separatorBefore: true,
                  title: 'Add .gitignore rules for this path',
                  children: ignoreSubmenu(
                    f,
                    store,
                    state.status?.files.some(x => x.untracked) ?? false
                  )
                },
                {
                  label: 'Discard changes',
                  danger: true,
                  onSelect: () => store.discardFile(f.path)
                }
              ])
            )
          }}
        />
      ))}

      {filtered && (
        <div className="filter-meta">
          showing {shown.length} of {files.length}
        </div>
      )}
      {menu !== null && <ContextMenu menu={menu} onClose={() => setMenu(null)} />}
    </div>
  )
}

// ---------------------------------------------------------------- history

export function HistoryQueue(): JSX.Element {
  const state = useStoreState()
  const store = useStore()
  const [menu, setMenu] = useState<ContextMenuState | null>(null)
  // The marks came from git in the same reply that drew these rows, so an
  // unpublished branch still gets an honest number where there is no `ahead`
  // count to quote. See progressive.unpushedStory.
  return (
    <div className="changes-list">
      <div className="changes-toolbar history-filters">
        <input
          className="filter-input"
          placeholder="Author"
          aria-label="Filter commits by author"
          value={state.logAuthor}
          onChange={e => store.setLogAuthor(e.target.value)}
        />
      </div>

      {state.commitsLoading && state.commits.length === 0 && (
        <div className="sidebar-message">Loading history…</div>
      )}
      {state.logError !== null && (
        <div className="sidebar-message error">
          <strong>History can't be read.</strong>
          <p>{state.logError}</p>
          <p>
            <button className="mini" onClick={() => void store.refreshLog()}>
              Try again
            </button>
          </p>
        </div>
      )}
      {!state.commitsLoading &&
        state.logError === null &&
        state.commits.length === 0 && (
          <div className="sidebar-message">
            <strong>
              {state.logSearch.length > 0 || state.logAuthor.length > 0
                ? 'No commits match'
                : 'No commits yet'}
            </strong>
            <p>
              {state.logSearch.length > 0 || state.logAuthor.length > 0
                ? 'Try a different search or author.'
                : 'Your history will show up here.'}
            </p>
          </div>
        )}

      {state.commits.map(c => (
        <div
          key={c.sha}
          className={`commit-row${state.selectedCommit?.sha === c.sha ? ' selected' : ''}`}
          onClick={() => void store.selectCommit(c)}
          onContextMenu={e => {
            e.preventDefault()
            void store.selectCommit(c)
            setMenu(
              menuStateFromEvent(e, [
                {
                  label: 'Copy full SHA',
                  onSelect: () => void store.copyText(c.sha, 'Commit SHA')
                },
                {
                  label: 'Create branch from commit…',
                  onSelect: () => store.createBranchFromSelectedCommit()
                },
                ...(!c.isMerge
                  ? [
                      {
                        label: 'Uncommit commit…',
                        onSelect: () => store.uncommitSelectedCommit()
                      }
                    ]
                  : []),
                {
                  label: 'Cherry-pick commit…',
                  onSelect: () => store.cherryPickSelectedCommit()
                },
                {
                  label: 'Revert commit…',
                  danger: true,
                  onSelect: () => store.revertSelectedCommit()
                },
                {
                  label: 'View commit on GitHub',
                  separatorBefore: true,
                  onSelect: () => void store.viewOnGitHub({ kind: 'commit', sha: c.sha })
                }
              ])
            )
          }}
        >
          <span className="avatar" title={c.authorName}>
            {initials(c.authorName)}
          </span>
          <span className="commit-summary">
            {c.summary}
            {c.isMerge && <span className="badge">merge</span>}
            {c.unpushed && (
              <span
                className="badge div mark"
                role="img"
                aria-label={unpushedMarkTitle(state.status)}
                title={unpushedMarkTitle(state.status)}
              >
                ↑
              </span>
            )}
          </span>
          {!c.isMerge && c.unpushed && (
            <span
              className="conflict-actions commit-row-actions"
              onClick={e => e.stopPropagation()}
            >
              <button
                className="mini"
                title="Undo this commit and bring its changes back to Review"
                disabled={state.busy !== null}
                onClick={() => store.uncommit(c)}
              >
                Uncommit
              </button>
            </span>
          )}
          <span className="commit-meta">
            {relativeTime(c.date)}
            <br />
            <small>{c.sha.slice(0, 7)}</small>
          </span>
        </div>
      ))}

      {state.commits.length > 0 && !state.logExhausted && (
        <button
          className="mini load-more"
          disabled={state.commitsLoading}
          onClick={() => void store.loadMoreCommits()}
        >
          {state.commitsLoading ? 'Loading…' : 'Load more commits'}
        </button>
      )}
      {menu !== null && <ContextMenu menu={menu} onClose={() => setMenu(null)} />}
    </div>
  )
}

// ------------------------------------------------------------------ outbox

/**
 * The Outbox desk's queue: the commits this branch owes the remote, newest
 * first, each with its Uncommit. The rows come from the same `getLog` walk
 * the History desk uses, restricted to the outgoing range — one definition
 * of "unpushed", shared with the ↑ chip, the tab badge, and the menu.
 */
export function OutboxQueue(): JSX.Element {
  const state = useStoreState()
  const store = useStore()
  const [menu, setMenu] = useState<ContextMenuState | null>(null)
  // The marks came from git in the same reply that drew these rows, so an
  // unpublished branch still gets an honest number where there is no
  // `ahead` count to quote. See progressive.unpushedStory.
  const story = unpushedStory(
    state.status,
    state.commits.filter(c => c.unpushed).length
  )
  const hasMerge = state.commits.some(c => c.isMerge)

  return (
    <div className="changes-list">
      <div className="changes-toolbar history-filters">
        <input
          className="filter-input"
          placeholder="Author"
          aria-label="Filter commits by author"
          value={state.logAuthor}
          onChange={e => store.setLogAuthor(e.target.value)}
        />
      </div>

      {state.commits.length > 0 && (
        <div className="queue-label" title={story.title}>
          Unpushed <b>{state.commits.length}</b>
          <button
            className="mini outbox-uncommit-all"
            title={
              hasMerge
                ? 'Undo every unpushed commit at once and bring all their changes back to Review — a merge in the range must be uncommitted individually'
                : 'Undo every unpushed commit at once and bring all their changes back to Review'
            }
            disabled={state.busy !== null}
            onClick={() => store.uncommitAllUnpushed()}
          >
            Uncommit all
          </button>
        </div>
      )}

      {state.commitsLoading && state.commits.length === 0 && (
        <div className="sidebar-message">Loading…</div>
      )}
      {state.logError !== null && (
        <div className="sidebar-message error">
          <strong>History can't be read.</strong>
          <p>{state.logError}</p>
          <p>
            <button className="mini" onClick={() => void store.refreshLog()}>
              Try again
            </button>
          </p>
        </div>
      )}
      {!state.commitsLoading &&
        state.logError === null &&
        state.commits.length === 0 && (
          <div className="sidebar-message">
            <strong>{story.emptyTitle}</strong>
            <p>{story.emptyHint}</p>
          </div>
        )}

      {state.commits.map(c => (
        <div
          key={c.sha}
          className={`commit-row${state.selectedCommit?.sha === c.sha ? ' selected' : ''}`}
          onClick={() => void store.selectCommit(c)}
          onContextMenu={e => {
            e.preventDefault()
            void store.selectCommit(c)
            setMenu(
              menuStateFromEvent(e, [
                {
                  label: 'Copy full SHA',
                  onSelect: () => void store.copyText(c.sha, 'Commit SHA')
                },
                ...(!c.isMerge
                  ? [
                      {
                        label: 'Uncommit commit…',
                        onSelect: () => store.uncommitSelectedCommit()
                      }
                    ]
                  : []),
                {
                  label: 'Uncommit all…',
                  onSelect: () => store.uncommitAllUnpushed()
                }
              ])
            )
          }}
        >
          <span className="avatar" title={c.authorName}>
            {initials(c.authorName)}
          </span>
          <span className="commit-summary">
            {c.summary}
            {c.isMerge && <span className="badge">merge</span>}
            {c.unpushed && (
              <span
                className="badge div mark"
                role="img"
                aria-label={unpushedMarkTitle(state.status)}
                title={unpushedMarkTitle(state.status)}
              >
                ↑
              </span>
            )}
          </span>
          {!c.isMerge && c.unpushed && (
            <span
              className="conflict-actions commit-row-actions"
              onClick={e => e.stopPropagation()}
            >
              <button
                className="mini"
                title="Undo this commit and bring its changes back to Review"
                disabled={state.busy !== null}
                onClick={() => store.uncommit(c)}
              >
                Uncommit
              </button>
            </span>
          )}
          <span className="commit-meta">
            {relativeTime(c.date)}
            <br />
            <small>{c.sha.slice(0, 7)}</small>
          </span>
        </div>
      ))}

      {menu !== null && <ContextMenu menu={menu} onClose={() => setMenu(null)} />}
    </div>
  )
}

// --------------------------------------------------------------- conflicts

export function ConflictsQueue(): JSX.Element {
  const state = useStoreState()
  const conflicted = (state.status?.files ?? []).filter(
    f => f.kind === 'conflicted'
  )
  const shown = conflicted.filter(f => fileMatches(f, state.deskFilter))

  if (conflicted.length === 0) {
    return (
      <div className="sidebar-message">
        <strong>No conflicts</strong>
        <p>Nothing is waiting to be resolved.</p>
      </div>
    )
  }

  return (
    <div className="changes-list">
      <div className="queue-label">
        Conflicted files <b>{shown.length === conflicted.length ? conflicted.length : `${shown.length} of ${conflicted.length}`}</b>
      </div>
      {shown.length === 0 && (
        <div className="sidebar-message">
          <strong>No files match</strong>
          <p>Nothing matches "{state.deskFilter.trim()}".</p>
        </div>
      )}
      {shown.map(f => (
        <FileRow
          key={f.path}
          file={f}
          checked={false}
          showCheck={false}
          showBadges={false}
          selected={state.selectedFilePath === f.path}
        />
      ))}
    </div>
  )
}

export function ResolveHelp(): JSX.Element {
  const state = useStoreState()
  const store = useStore()
  const conflicted = (state.status?.files ?? []).filter(
    f => f.kind === 'conflicted'
  ).length
  const batch = state.aiBatch
  const workflow = workflowKindOf(
    state.status?.inProgress ?? { merge: false, rebase: false, cherryPick: false, revert: false }
  )

  return (
    <div className="resolve-help">
      {conflicted > 0 ? (
        <>
          <strong>
            {conflicted} conflicted file{conflicted === 1 ? '' : 's'}
          </strong>
          <p>
            Press <b>✨ AI</b> to let the merge agent combine both sides (it
            asks you when unsure), <b>ours</b> to keep your branch&apos;s
            version, <b>theirs</b> to take the incoming one, or <b>done</b>{' '}
            after editing the markers by hand. The diff shows the conflict
            markers as they sit on disk.
          </p>
          {(conflicted > 1 || batch !== null) && (
            <div className="batch-actions">
              {batch === null ? (
                <button
                  className="btn ai"
                  disabled={state.aiMerge !== null || state.busy !== null}
                  title="Run the merge agent over every conflicted file, one after another. It will not stop to ask in this mode — anything it refuses to guess stays conflicted for you."
                  onClick={() => store.resolveAllConflictsWithAi()}
                >
                  ✨ Resolve all with AI
                </button>
              ) : (
                <>
                  <span className="batch-progress" title={batch.current}>
                    <span className="spinner" />{' '}
                    {Math.min(batch.outcomes.length + 1, batch.total)} of{' '}
                    {batch.total}
                    <code className="batch-current">{batch.current}</code>
                  </span>
                  <button
                    className="mini danger"
                    title="Stop the pass; files it already merged stay merged"
                    onClick={() => store.stopAiBatch()}
                  >
                    Stop
                  </button>
                </>
              )}
            </div>
          )}
          {batch !== null && (
            <p>
              Asking one file at a time lets the agent ask you back; the batch
              pass merges what it can and leaves the rest conflicted.
            </p>
          )}
          {workflow !== null && (
            <>
              <p>
                When nothing is left conflicted, <b>Continue</b> finishes the{' '}
                {workflow === 'merge' ? 'merge' : workflow === 'rebase' ? 'rebase' : workflow === 'revert' ? 'revert' : 'cherry-pick'}
                ; <b>Abort</b> restores the state from before it started.
              </p>
              <div className="workflow-actions">
                <button
                  className="btn"
                  disabled={state.busy !== null || conflicted > 0}
                  onClick={() => store.continueWorkflow(workflow)}
                >
                  Continue
                </button>
                <button
                  className="btn"
                  disabled={state.busy !== null}
                  onClick={() => store.abortWorkflow(workflow)}
                >
                  Abort
                </button>
              </div>
            </>
          )}
        </>
      ) : (
        <>
          <strong>Nothing is conflicted — you're clear.</strong>
          <p>
            Back to <b>Review</b> to commit the resolved files; git already
            staged the ones you marked done.
          </p>
          {workflow !== null && (
            <div className="workflow-actions">
              <button
                className="btn primary"
                disabled={state.busy !== null}
                onClick={() => store.continueWorkflow(workflow)}
              >
                Continue {workflow === 'merge' ? 'merge' : workflow === 'rebase' ? 'rebase' : workflow === 'revert' ? 'revert' : 'cherry-pick'}
              </button>
              <button
                className="btn"
                disabled={state.busy !== null}
                onClick={() => store.abortWorkflow(workflow)}
              >
                Abort
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ stash

export function StashQueue(): JSX.Element {
  const state = useStoreState()
  const store = useStore()
  const shown = state.stashes.filter(s =>
    matches(`${s.message} ${s.branch} ${s.label}`, state.deskFilter)
  )

  return (
    <div className="changes-list">
      <div className="queue-label">
        Stashes <b>{shown.length === state.stashes.length ? state.stashes.length : `${shown.length} of ${state.stashes.length}`}</b>
      </div>
      {state.stashes.length === 0 && (
        <div className="sidebar-message">
          <strong>Nothing is stashed</strong>
          <p>
            Use <b>Stash</b> in the Review toolbar to park all working changes
            here.
          </p>
        </div>
      )}
      {shown.length === 0 && state.stashes.length > 0 && (
        <div className="sidebar-message">
          <strong>No stashes match</strong>
          <p>Nothing matches "{state.deskFilter.trim()}".</p>
        </div>
      )}
      {shown.map(entry => (
        <div
          key={entry.label}
          className={`stash-row${state.selectedStashIndex === entry.index ? ' selected' : ''}`}
          onClick={() => store.selectStash(entry.index)}
        >
          <span className="stash-message" title={entry.message}>
            {entry.message || entry.label}
            {entry.branch.length > 0 && (
              <small className="file-dir"> on {entry.branch}</small>
            )}
            {entry.date.length > 0 && (
              <small className="file-dir"> · {relativeTime(entry.date)}</small>
            )}
          </span>
          <span className="conflict-actions" onClick={e => e.stopPropagation()}>
            <button
              className="mini"
              title="Restore these changes and keep the stash entry"
              disabled={state.busy !== null}
              onClick={() => store.restoreStash(entry, false)}
            >
              Apply
            </button>
            <button
              className="mini"
              title="Restore these changes and remove the stash entry"
              disabled={state.busy !== null}
              onClick={() => store.restoreStash(entry, true)}
            >
              Pop
            </button>
            <button
              className="mini danger"
              title="Delete this stash permanently"
              disabled={state.busy !== null}
              onClick={() => store.dropStash(entry)}
            >
              Drop
            </button>
          </span>
        </div>
      ))}
    </div>
  )
}

export function StashDetail(): JSX.Element {
  const state = useStoreState()
  const store = useStore()
  const entry = state.stashes.find(s => s.index === state.selectedStashIndex)
  if (entry === undefined) {
    return (
      <div className="diff-view empty-diff">
        <h2>{state.stashes.length === 0 ? 'Nothing is stashed' : 'Select a stash'}</h2>
        <p>
          {state.stashes.length === 0
            ? 'Stashed changes will appear here, ready to apply back to your working directory.'
            : 'Pick a stash on the left to see where it came from and restore it.'}
        </p>
      </div>
    )
  }
  return (
    <div className="stash-detail">
      <div className="stash-detail-head">
        <strong>{entry.message || entry.label}</strong>
        <code>{entry.label}</code>
      </div>
      <div className="stash-detail-meta">
        {entry.branch.length > 0 ? `Stashed from ${entry.branch}` : 'Stashed'}
        {entry.date.length > 0 ? ` · ${new Date(entry.date).toLocaleString()}` : ''}
      </div>
      {entry.description.length > 0 && (
        <p className="confirm-message stash-detail-description">
          {entry.description}
        </p>
      )}
      <div className="commit-actions">
        {state.aiBusy && state.selectedStashIndex === entry.index ? (
          <button
            className="btn ai"
            onClick={() => store.cancelGeneration()}
            title="Cancel generation"
          >
            <span className="spinner" /> Cancel
          </button>
        ) : (
          <button
            className="btn ai"
            disabled={state.busy !== null}
            onClick={() => void store.summarizeStash(entry)}
            title="Describe these stashed changes with the AI agent and store the summary on the entry"
          >
            ✨ Summarize
          </button>
        )}
      </div>
      <p className="stash-detail-note">
        <b>Apply</b> restores these changes and keeps the entry; <b>Pop</b>{' '}
        restores and removes it. A restore needs a clean working directory —
        commit or discard current changes first.
      </p>
    </div>
  )
}

// ------------------------------------------------------------ commit tray

export function CommitTray(): JSX.Element {
  const state = useStoreState()
  const store = useStore()
  const { nonce: celebrateNonce, celebrating } = useCelebration('commit')
  const draft = state.drafts.get(state.selectedRepo?.path ?? '')
  const summary = draft?.summary ?? ''
  const description = draft?.description ?? ''
  const branch = state.status?.branch ?? 'main'
  const overlong = summary.length > 50
  const amending = state.amend !== null
  const busy = state.busy !== null
  const total = state.status?.files.length ?? 0
  const ahead = state.status?.ahead ?? 0
  const behind = state.status?.behind ?? 0
  const gone = state.status?.upstreamGone === true
  // An upstream deleted on the remote still has a name, but nothing to pull
  // from and nothing to compare against: the tray treats it as unpublished
  // work, exactly as the strip's verb does (see progressive.syncVerb).
  const hasUpstream = state.status?.upstream !== undefined && !gone
  // The same conversion as the strip's Sync button: a diverged branch — or a
  // push that just bounced off a moved-ahead remote — turns the tray's Push
  // into the compound Pull & Push verb, whose click pulls first and pushes
  // automatically (see store.pullThenPush and progressive.syncVerb).
  const diverged = !gone && (state.pushNeedsPull || (behind > 0 && ahead > 0))
  const checked = draft?.checked ?? new Set<string>()
  // Staged files are the commit baseline; ticking only adds to it.
  const staged = new Set(
    (state.status?.files ?? []).filter(f => f.staged).map(f => f.path)
  )
  const scope = new Set([...checked, ...staged])
  const scopeTitle =
    scope.size === 0
      ? 'Nothing to commit — stage a file or tick one to include it.'
      : `This commit will contain exactly:\n${[...scope].join('\n')}`
  // Both verbs arm with a ring the instant git makes them true: staging or
  // checking the first file arms Commit; a landed commit turns ahead 0 → n
  // and arms Push.
  const commitEnabled = !(busy || state.aiBusy || (scope.size === 0 && !amending))
  const pushEnabled = !(
    busy ||
    state.aiBusy ||
    state.status === null ||
    (ahead === 0 && hasUpstream)
  )
  const commitArmed = useJustArmed(commitEnabled)
  const pushArmed = useJustArmed(pushEnabled)
  const push = pushStory(state)

  return (
    <>
      {amending && (
        <div className="amend-bar">
          <span>
            Editing <code>{state.amend?.sha.slice(0, 7)}</code>
          </span>
          <button className="mini" onClick={() => store.cancelAmend()}>
            Cancel
          </button>
        </div>
      )}
      <div className="commit-field">
        <input
          className={`summary${overlong ? ' overlong' : ''}`}
          placeholder="Summary (required)"
          aria-label="Commit summary"
          value={summary}
          onChange={e => store.setSummary(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault()
              void store.commit()
            }
          }}
        />
        {overlong && (
          <span className="length-warning">
            {summary.length} — keep summaries under 50 characters
          </span>
        )}
      </div>
      <textarea
        className="description"
        placeholder="Description"
        aria-label="Commit description"
        rows={3}
        value={description}
        onChange={e => store.setDescription(e.target.value)}
      />
      <div className="scope-line" title={scopeTitle}>
        <b>{scope.size} of {total}</b> files ·{' '}
        {state.scopeLoading ? (
          <>
            <span className="scope-adds">+…</span>{' '}
            <span className="scope-dels">−…</span>
          </>
        ) : (
          <>
            <span className="scope-adds">+{state.scopeAdds}</span>{' '}
            <span className="scope-dels">−{state.scopeDels}</span>
          </>
        )}
      </div>
      {state.settings?.hintsEnabled === true &&
        !state.hints.firstCommitDone &&
        scope.size === 0 &&
        !amending &&
        total > 0 && (
          <div className="scope-hint">
            Stage a file or tick one to include it in this commit.
          </div>
        )}
      <div className="commit-actions">
        {state.aiBusy ? (
          <button
            className="btn ai"
            onClick={() => store.cancelGeneration()}
            title="Cancel generation"
          >
            <span className="spinner" /> Cancel
          </button>
        ) : (
          <button
            className="btn ai"
            disabled={busy}
            onClick={() => void store.generateCommitMessage()}
            title="Generate a commit message with AI for the staged and selected files"
          >
            ✨ Generate
          </button>
        )}
        <button
          className={`btn primary commit${celebrating ? ' celebrating' : ''}${commitArmed ? ' arming' : ''}`}
          disabled={!commitEnabled}
          onClick={() => void store.commit()}
          title={
            scope.size === 0 && !amending
              ? 'Nothing to commit — stage some files or tick at least one'
              : 'Commit staged and selected files (Ctrl+Enter)'
          }
        >
          {state.busy === 'commit' ? (
            <>
              <span className="spinner" /> {amending ? 'Amending…' : 'Committing…'}
            </>
          ) : amending ? (
            <>Amend commit</>
          ) : (
            <>Commit to {branch}</>
          )}
          {celebrating && <ConfettiBurst nonce={celebrateNonce} />}
        </button>
        {/* The tray's Push joins the desk when it can act — it appears at the
            moment a commit lands ahead of the remote (or a branch is ready to
            publish), instead of sitting permanently dead next to Commit. When
            the branch has diverged it converts to Pull & Push in place, and it
            wears the same divergence chips the strip's verb does. */}
        {pushEnabled && (
          <button
            className={`btn push${pushArmed ? ' arming' : ''}${diverged ? ' sync-verb' : ''}`}
            aria-label={push.aria}
            onClick={() =>
              diverged ? void store.pullThenPush() : void store.doSync('push')
            }
            title={push.title}
          >
            {diverged && state.busy === 'pull' ? (
              <>
                <span className="spinner" /> Pulling…
              </>
            ) : state.busy === 'push' ? (
              <>
                <span className="spinner" /> Pushing…
              </>
            ) : (
              <>
                {push.label}
                {gone ? (
                  <UpstreamGoneChip upstream={state.status?.upstream ?? ''} />
                ) : (
                  <DivergenceChips ahead={ahead} behind={behind} />
                )}
              </>
            )}
          </button>
        )}
      </div>
    </>
  )
}

/**
 * What the tray's outgoing verb says, in one place, so its label, its tooltip
 * and its accessible name can never disagree — and so the tray's story stays
 * word-for-word the strip's story (see Header's SyncButton and
 * progressive.syncVerb, which this defers to).
 */
function pushStory(state: AppState): {
  label: string
  title: string
  aria: string
} {
  if (state.status === null)
    return { label: 'Push', title: 'Loading repository status…', aria: 'Push' }
  const ahead = state.status.ahead ?? 0
  const behind = state.status.behind ?? 0
  const upstream = state.status.upstream ?? 'origin'
  const branch = state.status.branch
  if (state.status.upstreamGone === true)
    return {
      label: 'Publish',
      title: `The remote branch this one tracked is gone — Pushing publishes ${branch} again and re-sets its upstream`,
      aria: `Publish ${branch} again — the upstream ${upstream} was deleted on the remote`
    }
  if (state.pushNeedsPull || (behind > 0 && ahead > 0))
    return {
      label: 'Pull & Push',
      title:
        'The branches have diverged — Pull lands the remote\u2019s commits first, then your Push follows automatically',
      aria: `Pull & Push — ${divergenceSentence(ahead, behind)} against ${upstream}`
    }
  if (state.status.upstream === undefined)
    return {
      label: 'Publish',
      title:
        'No upstream branch yet — Push publishes this branch and sets upstream on origin',
      aria: `Publish ${branch} — it is not on the remote yet`
    }
  return ahead > 0
    ? {
        label: 'Push',
        title: `Push ${commits(ahead)} to ${upstream}`,
        aria: `Push — ${commits(ahead)} to ${upstream}`
      }
    : {
        label: 'Push',
        title: `Nothing to push — ${branch} is up to date with ${upstream}`,
        aria: `Push — ${branch} is up to date with ${upstream}`
      }
}

// ----------------------------------------------------------------- shared

// The paused-workflow precedence lives in attention.ts, so the banner and
// the attention dialog can never disagree about which operation owns the
// worktree. workflowLabel stays here — it is banner copy, not dialog copy.

function workflowLabel(
  kind: 'merge' | 'rebase' | 'cherryPick' | 'revert',
  conflicts: number
): string {
  const base =
    kind === 'merge'
      ? 'Merge in progress'
      : kind === 'rebase'
        ? 'Rebase in progress'
        : kind === 'revert'
          ? 'Revert in progress'
          : 'Cherry-pick in progress'
  return conflicts > 0 ? `${base} — ${conflicts} conflict${conflicts === 1 ? '' : 's'}` : base
}

function IdentityForm(): JSX.Element {
  const state = useStoreState()
  const store = useStore()
  const [name, setName] = useState(state.identity?.name ?? '')
  const [email, setEmail] = useState(state.identity?.email ?? '')
  const [saving, setSaving] = useState(false)
  // The identity bridge: a signed-in provider already knows this person's
  // name and a commit-worthy email (GitHub's primary verified address, or
  // the noreply alias — see pickGitHubEmail). Signing in is auth, not
  // authorship, so the banner persists until git config says otherwise;
  // this turns the fix into one click instead of a lookup. Prefer the
  // account that actually carries an email; a login-only account can only
  // half-prefill.
  const bridged =
    state.accounts.find(a => typeof a.email === 'string' && a.email.length > 0) ??
    state.accounts[0] ??
    null
  const providerLabel =
    bridged?.provider === 'gitlab' ? 'GitLab' : 'GitHub'

  return (
    <div className="identity-form">
      {bridged !== null && (
        <p className="identity-note">
          Signed in as {bridged.login} — that&apos;s your push access, not
          your commit signature. Git needs a name and email of its own.
        </p>
      )}
      <input
        placeholder="Author name"
        aria-label="Author name"
        value={name}
        onChange={e => setName(e.target.value)}
      />
      <input
        placeholder="you@example.com"
        aria-label="Author email"
        value={email}
        onChange={e => setEmail(e.target.value)}
      />
      <button
        className="mini"
        disabled={saving || name.trim().length === 0 || email.trim().length === 0}
        onClick={() => {
          setSaving(true)
          void store.saveIdentity(name, email).finally(() => setSaving(false))
        }}
      >
        {saving ? 'Saving…' : 'Save'}
      </button>
      {bridged !== null && (
        <button
          className="mini"
          title={`Fill in ${bridged.displayName} <${bridged.email ?? 'no email on file'}> — edit before saving if you prefer a different address`}
          onClick={() => {
            setName(bridged.displayName)
            setEmail(bridged.email ?? '')
          }}
        >
          Use my {providerLabel} identity
        </button>
      )}
    </div>
  )
}

function FileRow({
  file,
  checked,
  selected,
  showCheck = true,
  showBadges = true,
  onContextMenu
}: {
  file: FileStatus
  checked: boolean
  selected: boolean
  showCheck?: boolean
  /** Staged/unstaged chips; hidden until the staging area holds anything. */
  showBadges?: boolean
  onContextMenu?: (e: React.MouseEvent<HTMLDivElement>) => void
}): JSX.Element {
  const store = useStore()
  const state = useStoreState()
  const dir = file.path.includes('/')
    ? file.path.slice(0, file.path.lastIndexOf('/') + 1)
    : ''
  const name = file.path.slice(dir.length)

  const kindLabel =
    file.kind === 'new'
      ? file.untracked
        ? 'new'
        : 'added'
      : file.kind === 'renamed'
        ? 'renamed'
        : file.kind === 'deleted'
          ? 'deleted'
          : file.kind === 'conflicted'
            ? 'conflict'
            : file.kind === 'copied'
              ? 'copied'
              : file.kind === 'type-changed'
                ? 'type'
                : 'modified'

  return (
    <div
      className={`file-row${selected ? ' selected' : ''}${file.kind === 'conflicted' ? ' conflicted' : ''}`}
      onClick={() => void store.selectFile(file.path)}
      onContextMenu={onContextMenu}
    >
      {showCheck && (
        <input
          type="checkbox"
          checked={checked}
          title="Include in this commit"
          onClick={e => e.stopPropagation()}
          onChange={() => store.toggleCheck(file.path)}
        />
      )}
      <span className={`status-glyph ${file.kind}`} title={kindLabel}>
        {file.kind === 'new'
          ? '＋'
          : file.kind === 'deleted'
            ? '－'
            : file.kind === 'conflicted'
              ? '!'
              : file.kind === 'renamed' || file.kind === 'copied'
                ? '⇄'
                : '●'}
      </span>
      <span className="file-path">
        <span className="file-dir">{dir}</span>
        <span className="file-name">{name}</span>
      </span>
      {file.kind === 'conflicted' ? (
        <span className="conflict-actions" onClick={e => e.stopPropagation()}>
          <button
            className={`mini ai${
              (state.aiMerge?.path === file.path && state.aiMerge.busy) ||
              state.aiBatch?.current === file.path
                ? ' thinking'
                : ''
            }`}
            title={
              state.aiBatch !== null
                ? 'The ✨ Resolve all pass is working through the conflicted list'
                : 'Ask the AI merge agent to combine both sides — it asks you when unsure'
            }
            disabled={state.aiMerge !== null || state.aiBatch !== null}
            onClick={() => store.startAiMerge(file.path)}
          >
            {(state.aiMerge?.path === file.path && state.aiMerge.busy) ||
            state.aiBatch?.current === file.path
              ? '…'
              : '✨ AI'}
          </button>
          <button
            className="mini"
            title="Keep the version from your branch"
            disabled={state.aiBatch !== null}
            onClick={() => store.resolveConflict(file.path, 'ours')}
          >
            ours
          </button>
          <button
            className="mini"
            title="Take the incoming version"
            disabled={state.aiBatch !== null}
            onClick={() => store.resolveConflict(file.path, 'theirs')}
          >
            theirs
          </button>
          <button
            className="mini"
            title="Stage the file as it is (markers edited away by hand)"
            disabled={state.aiBatch !== null}
            onClick={() => store.resolveConflict(file.path, 'resolved')}
          >
            done
          </button>
        </span>
      ) : (
        <>
          {showBadges &&
            (file.staged ? (
              <button
                className="badge staged"
                title="Staged — click to unstage"
                onClick={e => {
                  e.stopPropagation()
                  store.toggleStaged(file.path)
                }}
              >
                staged
              </button>
            ) : (
              file.hasWorktreeChanges && (
                <span className="badge unstaged">unstaged</span>
              )
            ))}
          <button
            className="discard"
            title="Discard changes"
            onClick={e => {
              e.stopPropagation()
              store.discardFile(file.path)
            }}
          >
            ×
          </button>
        </>
      )}
    </div>
  )
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).slice(0, 2)
  return parts.map(p => p[0]?.toUpperCase() ?? '').join('') || '?'
}
