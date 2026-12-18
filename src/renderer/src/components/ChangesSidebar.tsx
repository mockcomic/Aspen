import type { JSX } from 'react'
import { useEffect, useRef, useState, type RefObject } from 'react'
import type { FileStatus, IgnoreRequest } from '../../../shared/models'
import { workflowKindOf } from '../attention'
import {
  useStore,
  useStoreState,
  type AppState,
  type DeskStatusFilter
} from '../store'
import { isPlainEnter } from '../keys'
import { relativeTime } from '../time'
import { hostLabelOf } from '../host-label'
import {
  ContextMenu,
  menuStateFromEvent,
  type ContextMenuItem,
  type ContextMenuState
} from './ContextMenu'
import { ConfettiBurst, useCelebration } from './Celebration'
import { DiffView } from './DiffView'
import { useJustArmed } from '../motion'
import rawEmojiDb from '../../../shared/emoji-db.json'
import {
  applyEmojiShortcode,
  buildEmojiDb,
  emojiShortcodeAt,
  filterEmojiDb
} from '../../../shared/emoji'

const EMOJI_DB = buildEmojiDb(
  rawEmojiDb as ReadonlyArray<{
    emoji?: string
    aliases?: ReadonlyArray<string>
    tags?: ReadonlyArray<string>
  }>
)
import { showStagedBadges, unpushedStory } from '../progressive'
import { DivergenceChips, UpstreamGoneChip } from './BranchBadges'
import { commits, divergenceSentence, unpushedMarkTitle } from '../divergence'

function EmojiPickerButton({
  summaryRef
}: {
  summaryRef: RefObject<HTMLInputElement | null>
}): JSX.Element {
  const store = useStore()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) {
      setQuery('')
      return
    }
    const handler = (e: MouseEvent) => {
      if (
        wrapRef.current !== null &&
        !wrapRef.current.contains(e.target as Node)
      ) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  function insert(char: string): void {
    const input = summaryRef.current
    const value = input?.value ?? ''
    const start = input?.selectionStart ?? value.length
    const end = input?.selectionEnd ?? value.length
    const next = value.slice(0, start) + char + value.slice(end)
    store.setSummary(next)
    setOpen(false)
    requestAnimationFrame(() => {
      input?.focus()
      const caret = start + char.length
      input?.setSelectionRange(caret, caret)
    })
  }

  return (
    <div className="emoji-wrap" ref={wrapRef}>
      <button
        className="mini"
        title="Insert an emoji"
        aria-label="Insert an emoji"
        onClick={() => setOpen(o => !o)}
      >
        🙂
      </button>
      {open && (
        <div className="emoji-popover">
          <input
            className="emoji-search"
            placeholder="Search emoji…"
            aria-label="Search emoji"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          {filterEmojiDb(EMOJI_DB, query, 120).map(entry => (
            <button
              key={`${entry.emoji}-${entry.shortcodes[0] ?? ''}`}
              className="emoji-cell"
              title={entry.shortcodes.join(', ')}
              onClick={() => {
                insert(entry.emoji)
                setQuery('')
              }}
            >
              {entry.emoji}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function matches(path: string, filter: string): boolean {
  const needle = filter.trim().toLowerCase()
  return needle.length === 0 || path.toLowerCase().includes(needle)
}

function fileMatches(file: FileStatus, filter: string): boolean {
  return (
    matches(file.path, filter) ||
    (file.oldPath !== undefined && matches(file.oldPath, filter))
  )
}

function commitDate(iso: string, absolute: boolean): string {
  if (!absolute) return relativeTime(iso)
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString()
}

interface PathParts {
  readonly dir: string
  readonly name: string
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
  const draftData = state.drafts.get(state.selectedRepo?.path ?? '')
  const statusFilter = state.deskStatusFilter
  const shown = files.filter(
    f =>
      fileMatches(f, state.deskFilter) &&
      (statusFilter === 'all' ||
        (statusFilter === 'new' && (f.kind === 'new' || f.untracked)) ||
        (statusFilter === 'modified' && f.kind === 'modified') ||
        (statusFilter === 'deleted' && f.kind === 'deleted') ||
        (statusFilter === 'included' &&
          (f.staged || draftData?.checked.has(f.path) === true)) ||
        (statusFilter === 'other' &&
          (f.kind === 'renamed' ||
            f.kind === 'copied' ||
            f.kind === 'type-changed' ||
            f.kind === 'conflicted')))
  )
  const includedCount = files.filter(
    f => f.staged || draftData?.checked.has(f.path) === true
  ).length
  const statusChips: Array<{
    id: DeskStatusFilter
    label: string
    title: string
    count: number
  }> = [
    { id: 'all', label: 'All', title: 'Every changed file', count: files.length },
    {
      id: 'new',
      label: 'New',
      title: 'Added or untracked files',
      count: files.filter(f => f.kind === 'new' || f.untracked).length
    },
    {
      id: 'modified',
      label: 'Modified',
      title: 'Files with modifications',
      count: files.filter(f => f.kind === 'modified').length
    },
    {
      id: 'deleted',
      label: 'Deleted',
      title: 'Deleted files',
      count: files.filter(f => f.kind === 'deleted').length
    },
    {
      id: 'included',
      label: 'Included',
      title: 'Only the files this commit will contain (staged or ticked)',
      count: includedCount
    },
    {
      id: 'other',
      label: 'Other',
      title: 'Renamed, copied, type-changed and conflicted files',
      count: files.filter(f =>
        ['renamed', 'copied', 'type-changed', 'conflicted'].includes(f.kind)
      ).length
    }
  ]
  const filtered = files.length > 0 && shown.length !== files.length
  const shownChecked = shown.filter(f => draftData?.checked.has(f.path) === true).length
  const allChecked = shown.length > 0 && shownChecked === shown.length
  const someChecked = shownChecked > 0 && !allChecked
  const tickedWithChanges =
    draftData === undefined
      ? 0
      : files.filter(f => draftData.checked.has(f.path)).length
  const identity = state.identity
  const needsIdentity =
    identity !== null && (identity.name === null || identity.email === null)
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

      {state.deskFilterBarOpen && (
        <div className="changes-toolbar status-filters">
          {statusChips.map(chip => (
            <button
              key={chip.id}
              className={`chip${state.deskStatusFilter === chip.id ? ' active' : ''}`}
              title={chip.title}
              onClick={() => store.setDeskStatusFilter(chip.id)}
            >
              {chip.label}
              {chip.count > 0 ? ` ${chip.count}` : ''}
            </button>
          ))}
        </div>
      )}

      <div className="changes-toolbar">
        <label className="select-all">
          <input
            type="checkbox"
            checked={allChecked}
            ref={el => {
              if (el !== null) el.indeterminate = someChecked
            }}
            onChange={e =>
              store.setAllChecked(
                e.target.checked,
                shown.map(file => file.path)
              )
            }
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
          <p>
            {state.deskFilter.trim().length > 0
              ? `Nothing matches "${state.deskFilter.trim()}".`
              : statusFilter === 'deleted'
                ? 'No deleted files.'
                : statusFilter === 'new'
                  ? 'No new files.'
                  : statusFilter === 'modified'
                    ? 'No modified files.'
                    : statusFilter === 'included'
                      ? 'No files are included in this commit.'
                      : statusFilter === 'other'
                        ? 'No renamed, copied, or conflicted files.'
                        : 'Nothing matches this filter.'}
          </p>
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

export function HistoryQueue(): JSX.Element {
  const state = useStoreState()
  const store = useStore()
  const [menu, setMenu] = useState<ContextMenuState | null>(null)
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
          className={`commit-row${state.selectedCommits.includes(c.sha) ? ' selected' : ''}`}
          tabIndex={0}
          role="button"
          onKeyDown={e => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
            e.preventDefault()
            void store.selectCommit(c)
          }}
          onClick={e => {
            if (e.ctrlKey || e.metaKey) store.toggleCommitSelection(c)
            else void store.selectCommit(c)
          }}
          onContextMenu={e => {
            e.preventDefault()
            if (!state.selectedCommits.includes(c.sha)) {
              void store.selectCommit(c)
            }
            setMenu(
              menuStateFromEvent(e, [
                {
                  label: 'Copy full SHA',
                  onSelect: () => void store.copyText(c.sha, 'Commit SHA')
                },
                ...(c.tags.length > 0
                  ? [
                      {
                        label: c.tags.length === 1 ? 'Copy tag' : 'Copy tags',
                        onSelect: () => store.copyTags(c)
                      }
                    ]
                  : []),
                {
                  label: 'Create branch from commit…',
                  onSelect: () => store.createBranchFromSelectedCommit()
                },
                {
                  label: 'Create tag on commit…',
                  onSelect: () => store.openCreateTag()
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
                  label: 'Cherry-pick selected commits…',
                  onSelect: () => store.cherryPickSelectedCommits()
                },
                {
                  label: 'Reorder selected commits…',
                  onSelect: () => store.openReorderCommits()
                },
                {
                  label: 'Squash selected commits…',
                  onSelect: () => store.openSquashCommits()
                },
                {
                  label: 'Revert commit…',
                  danger: true,
                  onSelect: () => store.revertSelectedCommit()
                },
                {
                  label: `View commit on ${hostLabelOf(state.webHostLabel)}`,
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
            {c.tags.map(tag => (
              <span className="badge tag" key={tag} title={`Tag ${tag}`}>
                {tag}
              </span>
            ))}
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
            {commitDate(c.date, state.settings?.absoluteDates ?? false)}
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

export function OutboxQueue(): JSX.Element {
  const state = useStoreState()
  const store = useStore()
  const [menu, setMenu] = useState<ContextMenuState | null>(null)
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
          tabIndex={0}
          role="button"
          onKeyDown={e => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
            e.preventDefault()
            void store.selectCommit(c)
          }}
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
            {commitDate(c.date, state.settings?.absoluteDates ?? false)}
            <br />
            <small>{c.sha.slice(0, 7)}</small>
          </span>
        </div>
      ))}

      {menu !== null && <ContextMenu menu={menu} onClose={() => setMenu(null)} />}
    </div>
  )
}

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
          <p>
            {state.deskFilter.trim().length > 0
              ? `Nothing matches "${state.deskFilter.trim()}".`
              : 'No conflicted files match this filter.'}
          </p>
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
          <p>
            {state.deskFilter.trim().length > 0
              ? `Nothing matches "${state.deskFilter.trim()}".`
              : 'No stashes match this filter.'}
          </p>
        </div>
      )}
      {shown.map(entry => (
        <div
          key={entry.label}
          className={`stash-row${state.selectedStashIndex === entry.index ? ' selected' : ''}`}
          tabIndex={0}
          onClick={() => store.selectStash(entry.index)}
          onKeyDown={e => {

            if (e.target !== e.currentTarget) return
            if (e.key !== 'Enter' && e.key !== ' ') return
            e.preventDefault()
            store.selectStash(entry.index)
          }}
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
  const repoPath = state.selectedRepo?.path ?? null

  useEffect(() => {
    if (entry !== undefined && state.stashDiffIndex !== entry.index) {
      store.loadStashDiff(entry.index)
    }
  }, [entry?.index, state.stashDiffIndex, repoPath, store])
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
      <div className="stash-detail-diff">
        <DiffView
          diff={state.stashDiffIndex === entry.index ? state.stashDiff : '…'}
          title={entry.label}
          error={state.stashDiffError}
          findSignal={state.findSignal}
          tabSize={state.settings?.diffTabSize ?? 4}
          onRetry={() => store.loadStashDiff(entry.index)}
          emptyTitle="No changes to show"
          emptyHint="This stash has no readable text changes."
        />
      </div>
    </div>
  )
}

export function CommitTray(): JSX.Element {
  const state = useStoreState()
  const store = useStore()
  const { nonce: celebrateNonce, celebrating } = useCelebration('commit')
  const summaryRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (state.summaryFocusSignal > 0) summaryRef.current?.focus()
  }, [state.summaryFocusSignal])
  const draft = state.drafts.get(state.selectedRepo?.path ?? '')
  const summary = draft?.summary ?? ''
  const description = draft?.description ?? ''
  const branch = state.status?.branch ?? 'main'
  const overlong =
    (state.settings?.showCommitLengthWarning ?? true) && summary.length > 50
  const [acIndex, setAcIndex] = useState(-1)
  const summaryNeedle = summary.trim().toLowerCase()
  const suggestions =
    summaryNeedle.length === 0
      ? []
      : state.recentSummaries
          .filter(
            s => s.toLowerCase().includes(summaryNeedle) && s !== summary
          )
          .slice(0, 6)

  const [emojiQuery, setEmojiQuery] = useState<string | null>(null)
  const [emojiAcIndex, setEmojiAcIndex] = useState(0)
  const emojiMatches =
    emojiQuery !== null ? filterEmojiDb(EMOJI_DB, emojiQuery, 8) : []
  const applyEmoji = (entry: { emoji: string }): void => {
    const caret = summaryRef.current?.selectionStart ?? summary.length
    const applied = applyEmojiShortcode(summary, caret, entry.emoji)
    store.setSummary(applied.text)
    setEmojiQuery(null)
    setEmojiAcIndex(0)
    requestAnimationFrame(() => {
      const el = summaryRef.current
      el?.focus()
      el?.setSelectionRange(applied.caret, applied.caret)
    })
  }
  const amending = state.amend !== null
  const busy = state.busy !== null
  const total = state.status?.files.length ?? 0
  const ahead = state.status?.ahead ?? 0
  const behind = state.status?.behind ?? 0
  const gone = state.status?.upstreamGone === true
  const hasUpstream = state.status?.upstream !== undefined && !gone
  const diverged = !gone && (state.pushNeedsPull || (behind > 0 && ahead > 0))
  const checked = draft?.checked ?? new Set<string>()
  const staged = new Set(
    (state.status?.files ?? []).filter(f => f.staged).map(f => f.path)
  )
  const scope = new Set([...checked, ...staged])
  const scopeTitle =
    scope.size === 0
      ? 'Nothing to commit — stage a file or tick one to include it.'
      : `This commit will contain exactly:\n${[...scope].join('\n')}`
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
          ref={summaryRef}
          className={`summary${overlong ? ' overlong' : ''}`}
          placeholder="Summary (required)"
          aria-label="Commit summary"
          spellCheck={state.settings?.commitSpellcheck ?? true}
          value={summary}
          onFocus={() => void store.ensureRecentSummaries()}
          onChange={e => {
            store.setSummary(e.target.value)
            setAcIndex(-1)
            const caret = e.target.selectionStart ?? e.target.value.length
            setEmojiQuery(emojiShortcodeAt(e.target.value, caret))
            setEmojiAcIndex(0)
          }}
          onKeyDown={e => {
            if (emojiQuery !== null && emojiMatches.length > 0) {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setEmojiAcIndex(i => (i + 1) % emojiMatches.length)
                return
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault()
                setEmojiAcIndex(i =>
                  i <= 0 ? emojiMatches.length - 1 : i - 1
                )
                return
              }
              if (
                (isPlainEnter(e) || e.key === 'Tab') &&
                emojiMatches[emojiAcIndex] !== undefined
              ) {
                e.preventDefault()
                applyEmoji(emojiMatches[emojiAcIndex]!)
                return
              }
            }
            if (suggestions.length > 0) {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setAcIndex(i => (i + 1) % suggestions.length)
                return
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault()
                setAcIndex(i =>
                  i <= 0 ? suggestions.length - 1 : i - 1
                )
                return
              }
              if (
                (isPlainEnter(e) || e.key === 'Tab') &&
                acIndex >= 0 &&
                suggestions[acIndex] !== undefined
              ) {
                e.preventDefault()
                store.setSummary(suggestions[acIndex]!)
                setAcIndex(-1)
                return
              }
            }
            if (
              e.key === 'Enter' &&
              (e.ctrlKey || e.metaKey) &&
              !e.nativeEvent.isComposing &&
              e.keyCode !== 229
            ) {
              e.preventDefault()
              void store.commit()
            } else if (e.key === 'Escape') {
              setAcIndex(-1)
              setEmojiQuery(null)
            }
          }}
        />
        {suggestions.length > 0 && (
          <div
            className="summary-suggest"
            role="listbox"
            aria-label="Recent commit summaries"
          >
            {suggestions.map((s, i) => (
              <button
                key={s}
                role="option"
                aria-selected={i === acIndex}
                className={`summary-suggest-item${i === acIndex ? ' active' : ''}`}
                onMouseDown={e => {
                  e.preventDefault()
                  store.setSummary(s)
                  setAcIndex(-1)
                }}
              >
                {s}
              </button>
            ))}
          </div>
        )}
        {emojiQuery !== null && emojiMatches.length > 0 && (
          <div
            className="summary-suggest emoji-suggest"
            role="listbox"
            aria-label="Emoji shortcodes"
          >
            {emojiMatches.map((m, i) => (
              <button
                key={`${m.emoji}-${m.shortcodes[0] ?? ''}`}
                role="option"
                aria-selected={i === emojiAcIndex}
                className={`summary-suggest-item${i === emojiAcIndex ? ' active' : ''}`}
                onMouseDown={e => {
                  e.preventDefault()
                  applyEmoji(m)
                }}
              >
                <span className="emoji-suggest-char">{m.emoji}</span>
                :{m.shortcodes[0] ?? ''}:
              </button>
            ))}
          </div>
        )}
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
        spellCheck={state.settings?.commitSpellcheck ?? true}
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
        <span className="commit-extras">
          <EmojiPickerButton summaryRef={summaryRef} />
          <button
            className="mini"
            title="Co-authors are added to the commit as Co-authored-by trailers"
            onClick={() => store.setCoAuthorsOpen(true)}
          >
            👥 Co-authors
            {state.coAuthors.length > 0 ? ` (${state.coAuthors.length})` : ''}
          </button>
        </span>
        {pushEnabled && (
          <button
            className={`btn push${pushArmed ? ' arming' : ''}${diverged ? ' sync-verb' : ''}`}
            aria-label={push.aria}
            disabled={state.busy !== null}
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
  const bridged =
    state.accounts.find(a => typeof a.email === 'string' && a.email.length > 0) ??
    state.accounts[0] ??
    null
  const providerLabel =
    bridged?.provider === 'gitlab'
      ? 'GitLab'
      : bridged?.provider === 'gitea'
        ? 'Gitea'
        : bridged?.provider === 'bitbucket'
          ? 'Bitbucket'
          : 'GitHub'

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
      tabIndex={0}
      onClick={() => void store.selectFile(file.path)}
      onKeyDown={e => {
        if (e.key === 'Enter') {
          e.preventDefault()
          void store.selectFile(file.path)
        }
      }}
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
                disabled={state.busy !== null}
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
            disabled={state.busy !== null}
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
