import type { JSX } from 'react'
import { useEffect, useState } from 'react'
import { call } from '../api'
import { useStore, useStoreState } from '../store'
import type { ResetMode, UncommittedChangesStrategy } from '../../../shared/models'
import { Dialog, Field } from './Dialog'
import { BranchDivergence } from './BranchBadges'
import { branchAriaLabel, divergenceTitleSuffix } from '../divergence'

// ---------------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------------

export function CreateTagDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()
  const [name, setName] = useState('')

  const sha = state.createTagSha
  useEffect(() => {
    if (sha === null) setName('')
  }, [sha])

  if (sha === null) return null

  const commit = state.commits.find(c => c.sha === sha)
  const valid = name.trim().length > 0 && !/\s/.test(name.trim())

  const create = (): void => {
    if (!valid) return
    void store.createTag(name)
  }

  return (
    <Dialog
      title="Create tag"
      onClose={() => store.setCreateTagSha(null)}
      footer={
        <>
          <button className="btn" onClick={() => store.setCreateTagSha(null)}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={!valid || state.busy !== null}
            onClick={create}
          >
            {state.busy === 'tag' ? <span className="spinner" /> : null} Create tag
          </button>
        </>
      }
    >
      <Field
        label="Tag name"
        hint={
          commit !== undefined
            ? `Points at ${sha.slice(0, 10)} — "${commit.summary.slice(0, 60)}". Annotated tags carry a message and a date.`
            : `Points at ${sha.slice(0, 10)}.`
        }
      >
        <input
          autoFocus
          placeholder="v1.0.0"
          value={name}
          onChange={e => setName(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') create()
          }}
        />
      </Field>
    </Dialog>
  )
}

export function DeleteTagDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()
  const [filter, setFilter] = useState('')

  useEffect(() => {
    if (!state.deleteTagOpen) setFilter('')
  }, [state.deleteTagOpen])

  if (!state.deleteTagOpen) return null

  const needle = filter.toLowerCase().trim()
  const tags = state.tags.filter(t => t.name.toLowerCase().includes(needle))

  return (
    <Dialog
      title="Delete tag"
      onClose={() => store.setDeleteTagOpen(false)}
      width={440}
    >
      <input
        className="popover-filter"
        autoFocus
        placeholder="Filter tags"
        value={filter}
        onChange={e => setFilter(e.target.value)}
      />
      <div className="dialog-branch-list">
        {tags.length === 0 && (
          <div className="popover-empty">No matching tags</div>
        )}
        {tags.map(t => (
          <button
            key={t.name}
            className="popover-item"
            disabled={state.busy !== null}
            title={`Delete "${t.name}"${t.date.length > 0 ? ` (created ${t.date.slice(0, 10)})` : ''}`}
            onClick={() => void store.deleteTag(t.name)}
          >
            <span className="branch-line">
              <span className="branch-name">{t.name}</span>
            </span>
            <small className="popover-path">{t.sha.slice(0, 10)}</small>
          </button>
        ))}
      </div>
      <span className="field-hint">
        Deleting a tag removes it locally. The remote keeps its own copy until
        you delete it there too.
      </span>
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// Reset / checkout commit
// ---------------------------------------------------------------------------

const RESET_MODES: ReadonlyArray<{
  mode: ResetMode
  label: string
  hint: string
}> = [
  {
    mode: 'soft',
    label: 'Soft',
    hint: 'Moves the branch back; every change from the dropped commits stays staged, ready to recommit.'
  },
  {
    mode: 'mixed',
    label: 'Mixed',
    hint: 'Moves the branch back; changes stay in the working tree but are unstaged.'
  },
  {
    mode: 'hard',
    label: 'Hard',
    hint: 'Moves the branch back and discards every change since — the working tree matches the commit exactly.'
  }
]

export function ResetToCommitDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()
  const [mode, setMode] = useState<ResetMode>('mixed')

  const sha = state.resetToCommitSha
  useEffect(() => {
    if (sha !== null) setMode('mixed')
  }, [sha])

  if (sha === null) return null

  const commit = state.commits.find(c => c.sha === sha)
  const dirty = (state.status?.files.length ?? 0) > 0

  return (
    <Dialog
      title="Reset to commit"
      onClose={() => store.setResetToCommitSha(null)}
      footer={
        <>
          <button className="btn" onClick={() => store.setResetToCommitSha(null)}>
            Cancel
          </button>
          <button
            className={`btn${mode === 'hard' ? ' danger' : ' primary'}`}
            disabled={state.busy !== null}
            onClick={() => void store.resetToCommit(mode)}
          >
            {state.busy === 'reset' ? <span className="spinner" /> : null} Reset{' '}
            {mode}
          </button>
        </>
      }
    >
      <span className="field-hint">
        The branch moves back to{' '}
        <strong>{sha.slice(0, 10)}</strong>
        {commit !== undefined && (
          <> — "{commit.summary.slice(0, 60)}"</>
        )}
        . Commits after it leave the branch (they stay recoverable in the
        reflog for a while).
      </span>
      {RESET_MODES.map(entry => (
        <label className="radio-row" key={entry.mode}>
          <input
            type="radio"
            name="reset-mode"
            checked={mode === entry.mode}
            onChange={() => setMode(entry.mode)}
          />
          <span>
            <strong>{entry.label}</strong>
            <br />
            <span className="field-hint">{entry.hint}</span>
          </span>
        </label>
      ))}
      {mode === 'hard' && dirty && (
        <span className="field-hint warning">
          You have {state.status?.files.length} uncommitted change
          {state.status?.files.length === 1 ? '' : 's'} — a hard reset throws
          them away.
        </span>
      )}
    </Dialog>
  )
}

const STRATEGIES: ReadonlyArray<{
  value: UncommittedChangesStrategy
  label: string
  hint: string
}> = [
  {
    value: 'stash-on-current-branch',
    label: 'Stash on the current branch',
    hint: 'Local changes are stashed first and stay with the branch you leave behind.'
  },
  {
    value: 'move-to-new-branch',
    label: 'Move changes along',
    hint: 'Git carries the uncommitted changes into the checkout; if that would overwrite them they are stashed and popped back.'
  },
  {
    value: 'ignore',
    label: 'Ignore local changes',
    hint: 'Checkout as-is — git refuses when a change would be lost.'
  }
]

export function CheckoutCommitDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()
  const [strategy, setStrategy] = useState<UncommittedChangesStrategy>(
    'stash-on-current-branch'
  )

  const sha = state.checkoutCommitSha
  useEffect(() => {
    if (sha !== null) setStrategy('stash-on-current-branch')
  }, [sha])

  if (sha === null) return null

  const commit = state.commits.find(c => c.sha === sha)
  const dirty = (state.status?.files.length ?? 0) > 0

  return (
    <Dialog
      title="Checkout commit"
      onClose={() => store.setCheckoutCommitSha(null)}
      footer={
        <>
          <button className="btn" onClick={() => store.setCheckoutCommitSha(null)}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={state.busy !== null}
            onClick={() => void store.checkoutCommit(sha, strategy)}
          >
            {state.busy === 'checkout' ? <span className="spinner" /> : null} Checkout
          </button>
        </>
      }
    >
      <span className="field-hint">
        Detaches HEAD at{' '}
        <strong>{sha.slice(0, 10)}</strong>
        {commit !== undefined && (
          <> — "{commit.summary.slice(0, 60)}"</>
        )}
        . Create a branch from here if you want to keep the position.
      </span>
      {dirty && (
        <span className="field-hint">
          You have {state.status?.files.length} uncommitted change
          {state.status?.files.length === 1 ? '' : 's'} — pick what happens to
          them:
        </span>
      )}
      {STRATEGIES.map(entry => (
        <label className="radio-row" key={entry.value}>
          <input
            type="radio"
            name="checkout-strategy"
            checked={strategy === entry.value}
            onChange={() => setStrategy(entry.value)}
          />
          <span>
            <strong>{entry.label}</strong>
            <br />
            <span className="field-hint">{entry.hint}</span>
          </span>
        </label>
      ))}
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// Squash-merge / rebase branch pickers
// ---------------------------------------------------------------------------

export function SquashMergeDialog(): JSX.Element | null {
  return <BranchPickDialog mode="squash" />
}

export function RebaseDialog(): JSX.Element | null {
  return <BranchPickDialog mode="rebase" />
}

function BranchPickDialog({ mode }: { mode: 'squash' | 'rebase' }): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()
  const [filter, setFilter] = useState('')
  const [selected, setSelected] = useState<{
    name: string
    remote?: string
  } | null>(null)

  const isOpen = mode === 'squash' ? state.squashMergeOpen : state.rebaseOpen
  const close = (): void => {
    if (mode === 'squash') store.setSquashMergeOpen(false)
    else store.setRebaseOpen(false)
  }

  useEffect(() => {
    if (!isOpen) {
      setFilter('')
      setSelected(null)
    }
  }, [isOpen])

  if (!isOpen) return null

  const current = state.status?.branch ?? '(detached)'
  const needle = filter.toLowerCase().trim()
  const locals = state.branches.filter(
    b => !b.current && b.name.toLowerCase().includes(needle)
  )
  const remotes = state.remoteBranches.filter(b =>
    b.name.toLowerCase().includes(needle)
  )
  const nothingFound = locals.length === 0 && remotes.length === 0

  const isSelected = (name: string, remote?: string): boolean =>
    selected !== null &&
    selected.name === name &&
    (remote ?? undefined) === (selected.remote ?? undefined)

  const run = (): void => {
    if (selected === null) return
    if (mode === 'squash') void store.squashMerge(selected.name, selected.remote)
    else void store.rebaseOnto(selected.name, selected.remote)
  }

  const verb = mode === 'squash' ? 'Squash & merge' : 'Rebase onto'

  return (
    <Dialog
      title={
        mode === 'squash'
          ? `Squash-merge a branch into "${current}"`
          : `Rebase "${current}" onto…`
      }
      onClose={close}
      width={520}
      footer={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={selected === null || state.busy !== null}
            onClick={run}
          >
            {state.busy !== null ? <span className="spinner" /> : null} {verb}
          </button>
        </>
      }
    >
      <input
        className="popover-filter"
        autoFocus
        placeholder="Filter branches"
        value={filter}
        onChange={e => setFilter(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') run()
        }}
      />
      <div className="dialog-branch-list">
        {nothingFound && (
          <div className="popover-empty">
            {state.branches.length + state.remoteBranches.length <= 1
              ? 'No other branches'
              : 'No matching branches'}
          </div>
        )}
        {locals.map(b => (
          <button
            key={`pick-local-${b.name}`}
            className={`popover-item${isSelected(b.name) ? ' active' : ''}`}
            aria-label={branchAriaLabel(b)}
            title={`${verb} "${b.name}"${divergenceTitleSuffix(b)}`}
            onClick={() => setSelected({ name: b.name })}
          >
            <span className="branch-line">
              <span className="branch-name">{b.name}</span>
              <BranchDivergence branch={b} current={current} />
            </span>
          </button>
        ))}
        {remotes.length > 0 && (
          <>
            <div className="popover-sep" />
            <div className="popover-heading">Remote branches</div>
            {remotes.map(b => (
              <button
                key={`pick-remote-${b.remote}-${b.name}`}
                className={`popover-item${
                  isSelected(b.name, b.remote) ? ' active' : ''
                }`}
                aria-label={branchAriaLabel(b)}
                title={`${verb} the remote-tracking branch ${b.remote}/${b.name}${divergenceTitleSuffix(b)}`}
                onClick={() => setSelected({ name: b.name, remote: b.remote })}
              >
                <span className="branch-line">
                  <span className="branch-name">{b.name}</span>
                  <BranchDivergence branch={b} current={current} />
                </span>
                <small className="popover-path">
                  {b.remote}/{b.name}
                </small>
              </button>
            ))}
          </>
        )}
      </div>
      <span className="field-hint">
        {mode === 'squash'
          ? `The chosen branch's changes land in the working tree and index, staged for one commit — no merge commit is created.`
          : `The chosen branch becomes the new base — your commits are replayed on top of it. Conflicts pause the rebase so you can continue or abort.`}
      </span>
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// Squash / reorder selected commits
// ---------------------------------------------------------------------------

export function SquashCommitsDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()
  const [onto, setOnto] = useState('')
  const [message, setMessage] = useState('')

  const shas = state.squashShas
  const commits = shas
    .map(sha => state.commits.find(c => c.sha === sha))
    .filter((c): c is NonNullable<typeof c> => c !== undefined)

  useEffect(() => {
    if (state.squashCommitsOpen && commits.length > 0) {
      const oldest = commits[commits.length - 1]
      setOnto(oldest.sha)
      setMessage(oldest.summary)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.squashCommitsOpen])

  if (!state.squashCommitsOpen) return null

  const ontoCommit = commits.find(c => c.sha === onto)

  return (
    <Dialog
      title="Squash selected commits"
      onClose={() => store.setSquashCommitsOpen(false)}
      width={520}
      footer={
        <>
          <button className="btn" onClick={() => store.setSquashCommitsOpen(false)}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={onto.length === 0 || message.trim().length === 0 || state.busy !== null}
            onClick={() => void store.squashSelectedCommits(onto, message)}
          >
            {state.busy === 'squash' ? <span className="spinner" /> : null} Squash{' '}
            {commits.length - 1} commit{commits.length - 1 === 1 ? '' : 's'}
          </button>
        </>
      }
    >
      <span className="field-hint">
        The selected commits fold into one commit — landing where the oldest
        selected commit sat — with the message you write. Conflicts pause the
        rebase so you can continue or abort.
      </span>
      <Field label="Squash onto">
        <select value={onto} onChange={e => setOnto(e.target.value)}>
          {commits.map(c => (
            <option key={c.sha} value={c.sha}>
              {c.summary.slice(0, 60)} ({c.sha.slice(0, 7)})
            </option>
          ))}
        </select>
      </Field>
      {ontoCommit !== undefined && (
        <Field
          label="Commit message"
          hint="Becomes the message of the squashed commit."
        >
          <textarea
            rows={3}
            value={message}
            onChange={e => setMessage(e.target.value)}
          />
        </Field>
      )}
      <div className="dialog-branch-list">
        {commits.map(c => (
          <div className="popover-item" key={c.sha}>
            <span className="branch-line">
              <span className="branch-name">{c.summary.slice(0, 60)}</span>
            </span>
            <small className="popover-path">
              {c.sha.slice(0, 10)}
              {c.sha === onto ? ' · squash target' : ''}
            </small>
          </div>
        ))}
      </div>
    </Dialog>
  )
}

export function ReorderCommitsDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()
  const [before, setBefore] = useState('')

  const shas = state.reorderShas
  const commits = shas
    .map(sha => state.commits.find(c => c.sha === sha))
    .filter((c): c is NonNullable<typeof c> => c !== undefined)

  useEffect(() => {
    if (state.reorderCommitsOpen) setBefore('')
  }, [state.reorderCommitsOpen])

  if (!state.reorderCommitsOpen) return null

  // Targets: every loaded commit except the ones being moved.
  const moving = new Set(shas)
  const targets = state.commits.filter(c => !moving.has(c.sha))

  return (
    <Dialog
      title="Reorder selected commits"
      onClose={() => store.setReorderCommitsOpen(false)}
      width={520}
      footer={
        <>
          <button className="btn" onClick={() => store.setReorderCommitsOpen(false)}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={state.busy !== null}
            onClick={() =>
              void store.reorderSelectedCommits(before === '' ? null : before)
            }
          >
            {state.busy === 'reorder' ? <span className="spinner" /> : null} Move
            {commits.length} commit{commits.length === 1 ? '' : 's'}
          </button>
        </>
      }
    >
      <span className="field-hint">
        The selected commits are replayed together — right before the commit you
        pick, or at the end of the history. Conflicts pause the rebase so you
        can continue or abort.
      </span>
      <Field label="Move before">
        <select value={before} onChange={e => setBefore(e.target.value)}>
          <option value="">— end of history (latest) —</option>
          {targets.map(c => (
            <option key={c.sha} value={c.sha}>
              {c.summary.slice(0, 60)} ({c.sha.slice(0, 7)})
            </option>
          ))}
        </select>
      </Field>
      <div className="dialog-branch-list">
        {commits.map(c => (
          <div className="popover-item" key={c.sha}>
            <span className="branch-line">
              <span className="branch-name">{c.summary.slice(0, 60)}</span>
            </span>
            <small className="popover-path">{c.sha.slice(0, 10)}</small>
          </div>
        ))}
      </div>
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// Compare to branch
// ---------------------------------------------------------------------------

export function CompareDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()
  const [filter, setFilter] = useState('')

  useEffect(() => {
    if (!state.compareOpen) setFilter('')
  }, [state.compareOpen])

  if (!state.compareOpen) return null

  const current = state.status?.branch ?? '(detached)'

  // --- picker view ---------------------------------------------------------
  if (state.compareResult === null) {
    const needle = filter.toLowerCase().trim()
    const locals = state.branches.filter(
      b => !b.current && b.name.toLowerCase().includes(needle)
    )
    const remotes = state.remoteBranches.filter(b =>
      b.name.toLowerCase().includes(needle)
    )
    const nothingFound = locals.length === 0 && remotes.length === 0

    return (
      <Dialog
        title="Compare to a branch…"
        onClose={() => store.setCompareOpen(false)}
        width={520}
        footer={
          <button className="btn" onClick={() => store.setCompareOpen(false)}>
            Cancel
          </button>
        }
      >
        <input
          className="popover-filter"
          autoFocus
          placeholder="Filter branches"
          value={filter}
          onChange={e => setFilter(e.target.value)}
        />
        <div className="dialog-branch-list">
          {state.compareLoading && (
            <div className="popover-empty">Comparing…</div>
          )}
          {!state.compareLoading && nothingFound && (
            <div className="popover-empty">No matching branches</div>
          )}
          {locals.map(b => (
            <button
              key={`cmp-local-${b.name}`}
              className="popover-item"
              title={`Compare "${current}" with "${b.name}"`}
              onClick={() => void store.compareTo(b.name)}
            >
              <span className="branch-line">
                <span className="branch-name">{b.name}</span>
                <BranchDivergence branch={b} current={current} />
              </span>
            </button>
          ))}
          {remotes.length > 0 && (
            <>
              <div className="popover-sep" />
              <div className="popover-heading">Remote branches</div>
              {remotes.map(b => (
                <button
                  key={`cmp-remote-${b.remote}-${b.name}`}
                  className="popover-item"
                  title={`Compare "${current}" with ${b.remote}/${b.name}`}
                  onClick={() => void store.compareTo(`${b.remote}/${b.name}`)}
                >
                  <span className="branch-line">
                    <span className="branch-name">{b.name}</span>
                  </span>
                  <small className="popover-path">
                    {b.remote}/{b.name}
                  </small>
                </button>
              ))}
            </>
          )}
        </div>
        <span className="field-hint">
          Pick a branch to compare against <strong>{current}</strong> — the
          divergence, the commits on each side, and whether a merge would
          conflict.
        </span>
      </Dialog>
    )
  }

  // --- result view -----------------------------------------------------------
  const result = state.compareResult
  const base = state.compareBase ?? ''
  const slash = base.indexOf('/')
  const baseName = slash === -1 ? base : base.slice(slash + 1)
  const baseRemote = slash === -1 ? undefined : base.slice(0, slash)

  const close = (): void => store.setCompareOpen(false)
  const act = (fn: () => void): void => {
    close()
    fn()
  }

  return (
    <Dialog
      title={`Compare "${current}" with ${base}`}
      onClose={close}
      width={640}
      footer={
        <>
          <button className="btn" onClick={close}>
            Close
          </button>
          <button
            className="btn"
            disabled={state.busy !== null}
            title={`Open the comparison on GitHub`}
            onClick={() =>
              act(() =>
                void store.viewOnGitHub({ kind: 'compare', branch: current, base: baseName })
              )
            }
          >
            View on GitHub
          </button>
          <button
            className="btn"
            disabled={state.busy !== null}
            title={`Rebase "${current}" onto ${baseName}`}
            onClick={() => act(() => void store.rebaseOnto(baseName, baseRemote))}
          >
            Rebase onto
          </button>
          <button
            className="btn"
            disabled={state.busy !== null}
            title={`Squash-merge ${baseName} into ${current}`}
            onClick={() => act(() => void store.squashMerge(baseName, baseRemote))}
          >
            Squash &amp; merge
          </button>
          <button
            className="btn primary"
            disabled={state.busy !== null}
            title={`Merge ${baseName} into ${current}`}
            onClick={() => act(() => void store.mergeBranch(baseName, baseRemote))}
          >
            Merge
          </button>
        </>
      }
    >
      <div className="compare-summary">
        <span className="badge div">
          {result.ahead} ahead
        </span>
        <span className="badge div behind">
          {result.behind} behind
        </span>
        {result.mergeable === 'clean' && (
          <span className="badge">mergeable</span>
        )}
        {result.mergeable === 'conflicts' && (
          <span className="badge" title="A merge would hit conflicts">
            conflicts
          </span>
        )}
        {result.mergeable === 'unknown' && (
          <span className="badge" title="This git cannot preview the merge">
            merge preview unavailable
          </span>
        )}
      </div>
      <div className="dialog-branch-list compare-list">
        <div className="popover-heading">Only in {base}</div>
        {result.baseCommits.length === 0 && (
          <div className="popover-empty">Nothing — {base} has no new commits</div>
        )}
        {result.baseCommits.map(c => (
          <div className="popover-item" key={c.sha}>
            <span className="branch-line">
              <span className="branch-name">{c.summary.slice(0, 70)}</span>
            </span>
            <small className="popover-path">{c.sha.slice(0, 10)}</small>
          </div>
        ))}
        <div className="popover-sep" />
        <div className="popover-heading">Only in {current}</div>
        {result.headCommits.length === 0 && (
          <div className="popover-empty">Nothing — {current} has no new commits</div>
        )}
        {result.headCommits.map(c => (
          <div className="popover-item" key={c.sha}>
            <span className="branch-line">
              <span className="branch-name">{c.summary.slice(0, 70)}</span>
            </span>
            <small className="popover-path">{c.sha.slice(0, 10)}</small>
          </div>
        ))}
      </div>
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// Worktrees
// ---------------------------------------------------------------------------

export function WorktreesDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()
  const [folder, setFolder] = useState('')
  const [newBranch, setNewBranch] = useState('')
  const [existingBranch, setExistingBranch] = useState('')

  useEffect(() => {
    if (state.worktreesOpen) {
      setFolder('')
      setNewBranch('')
      setExistingBranch('')
    }
  }, [state.worktreesOpen])

  if (!state.worktreesOpen) return null

  const chooseFolder = async (): Promise<void> => {
    const dir = await call('selectDirectory')
    if (dir !== null) setFolder(dir)
  }

  const add = (): void => {
    if (folder.trim().length === 0) return
    void store.createWorktree(folder, existingBranch, newBranch)
  }

  const canAdd =
    folder.trim().length > 0 &&
    (existingBranch.trim().length > 0 || newBranch.trim().length > 0)

  return (
    <Dialog
      title="Worktrees"
      onClose={() => store.setWorktreesOpen(false)}
      width={640}
      footer={
        <button className="btn" onClick={() => store.setWorktreesOpen(false)}>
          Close
        </button>
      }
    >
      <div className="dialog-branch-list">
        {state.worktrees.length === 0 && (
          <div className="popover-empty">No worktrees found</div>
        )}
        {state.worktrees.map(w => (
          <div className="popover-item worktree-row" key={w.path}>
            <span className="branch-line">
              <span className="branch-name">{w.path}</span>
              {w.isMain && <span className="badge">main</span>}
              {w.detached && <span className="badge">detached</span>}
              {w.locked && <span className="badge">locked</span>}
              {w.prunable && <span className="badge">prunable</span>}
            </span>
            <small className="popover-path">
              {w.branch !== null ? w.branch : w.head.slice(0, 10)}
            </small>
            <span className="worktree-actions">
              {!w.isMain && (
                <button
                  className="mini"
                  disabled={state.busy !== null}
                  onClick={() => void store.openWorktreeInAspen(w.path)}
                >
                  Open
                </button>
              )}
              {!w.isMain && (
                <button
                  className="mini"
                  disabled={state.busy !== null || w.prunable}
                  title="Move the worktree folder"
                  onClick={() => void store.moveWorktree(w.path)}
                >
                  Move…
                </button>
              )}
              {!w.isMain && (
                <button
                  className="mini danger"
                  disabled={state.busy !== null}
                  onClick={() => store.deleteWorktree(w.path)}
                >
                  Remove
                </button>
              )}
            </span>
          </div>
        ))}
      </div>

      <div className="worktree-add">
        <div className="worktree-add-head">New worktree</div>
        <Field label="Location" hint="An empty folder (or a new one) for the checked-out copy.">
          <span className="worktree-folder-row">
            <input
              placeholder="C:\repos\my-repo-wt"
              value={folder}
              onChange={e => setFolder(e.target.value)}
            />
            <button className="btn" onClick={() => void chooseFolder()}>
              Choose…
            </button>
          </span>
        </Field>
        <Field label="Branch" hint="Check out an existing branch, or create a new one from the current HEAD.">
          <select
            value={existingBranch}
            onChange={e => {
              setExistingBranch(e.target.value)
              if (e.target.value.length > 0) setNewBranch('')
            }}
          >
            <option value="">— new branch —</option>
            {state.branches
              .filter(b => !b.current)
              .map(b => (
                <option key={b.name} value={b.name}>
                  {b.name}
                </option>
              ))}
          </select>
          <input
            className="worktree-new-branch"
            placeholder="new-branch-name"
            value={newBranch}
            disabled={existingBranch.length > 0}
            onChange={e => {
              setNewBranch(e.target.value)
              if (e.target.value.trim().length > 0) setExistingBranch('')
            }}
          />
        </Field>
        <button
          className="btn primary"
          disabled={!canAdd || state.busy !== null}
          onClick={add}
        >
          {state.busy === 'worktree' ? <span className="spinner" /> : null} Add
          worktree
        </button>
      </div>
    </Dialog>
  )
}