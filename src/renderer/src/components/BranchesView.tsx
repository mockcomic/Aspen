import { useMemo, useState, type JSX } from 'react'
import { useStore, useStoreState } from '../store'

/**
 * Aspen's branches list (GD's branches-container / branch list view):
 * every local branch with upstream, ahead/behind and upstream-gone state,
 * plus checkout / merge / delete actions.
 */
export function BranchesView(): JSX.Element {
  const state = useStoreState()
  const store = useStore()
  const [filter, setFilter] = useState('')

  const branches = useMemo(() => {
    const needle = filter.toLowerCase().trim()
    return state.branches.filter(
      b =>
        needle.length === 0 ||
        b.name.toLowerCase().includes(needle) ||
        (b.upstream ?? '').toLowerCase().includes(needle)
    )
  }, [state.branches, filter])

  const current = state.status?.branch ?? null

  return (
    <div className="desk-pane branches-pane">
      <input
        className="popover-filter"
        placeholder="Search branches"
        aria-label="Search branches"
        value={filter}
        onChange={e => setFilter(e.target.value)}
      />
      <div className="dialog-branch-list gh-list branches-list">
        {state.branches.length === 0 && (
          <div className="popover-empty">
            {state.selectedRepo === null
              ? 'Select a repository to list its branches.'
              : 'No local branches.'}
          </div>
        )}
        {branches.map(branch => (
          <div className="popover-item gh-row" key={branch.name}>
            <span className="branch-line">
              <span className="branch-name">
                {branch.current ? '● ' : ''}
                {branch.name}
              </span>
              {branch.current && <span className="badge">current</span>}
              {branch.upstreamGone === true && (
                <span className="badge" title="The upstream branch was deleted">
                  upstream gone
                </span>
              )}
              {branch.ahead !== undefined && branch.ahead > 0 && (
                <span className="badge" title="Commits ahead of upstream">
                  ↑{branch.ahead}
                </span>
              )}
              {branch.behind !== undefined && branch.behind > 0 && (
                <span className="badge" title="Commits behind upstream">
                  ↓{branch.behind}
                </span>
              )}
            </span>
            <small className="popover-path">
              {branch.upstream ?? branch.remote ?? 'no upstream'} ·{' '}
              {branch.head.slice(0, 7)}
            </small>
            <span className="gh-row-actions">
              {!branch.current && (
                <button
                  className="mini"
                  disabled={state.busy !== null}
                  title="Check out this branch"
                  onClick={() => void store.checkoutBranch(branch.name)}
                >
                  Checkout
                </button>
              )}
              {!branch.current && (
                <button
                  className="mini"
                  disabled={state.busy !== null}
                  title={`Merge "${branch.name}" into "${current ?? '(detached)'}"`}
                  onClick={() => store.requestMergeBranch(branch.name)}
                >
                  Merge
                </button>
              )}
              {!branch.current && (
                <button
                  className="mini danger"
                  title="Delete this local branch"
                  onClick={() => store.deleteBranch(branch.name)}
                >
                  Delete
                </button>
              )}
            </span>
          </div>
        ))}
      </div>
      <span className="field-hint">
        Local branches with upstream tracking state. “Merge” merges into the
        current branch; “Delete” confirms first.
      </span>
    </div>
  )
}