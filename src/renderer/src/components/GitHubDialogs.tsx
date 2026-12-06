import type { JSX } from 'react'
import { useEffect, useState } from 'react'
import { call } from '../api'
import { useStore, useStoreState } from '../store'
import { Dialog } from './Dialog'
import { renderMarkdown } from '../../../shared/markdown'
import {
  filterMentionables,
  mentionCandidate
} from '../../../shared/mentions'

function openExternal(url: string): void {
  void call('openExternal', url)
}

function relativeDate(iso: string): string {
  if (iso.length === 0) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString()
}

// ---------------------------------------------------------------------------
// Pull requests
// ---------------------------------------------------------------------------

/**
 * The PR list body (GD's pull-request list). Shared by the dialog, the
 * dedicated Pulls desk tab, and future PR surfaces. Rows open the shared
 * issue/PR detail view.
 */
export function PullRequestList(): JSX.Element {
  const state = useStoreState()
  const store = useStore()
  const [filter, setFilter] = useState('')

  const needle = filter.toLowerCase().trim()
  const prs = state.pullRequests.filter(
    pr =>
      pr.title.toLowerCase().includes(needle) ||
      pr.headRef.toLowerCase().includes(needle) ||
      `#${pr.number}`.includes(needle)
  )

  return (
    <>
      <input
        className="popover-filter"
        placeholder="Filter by title, branch or number"
        value={filter}
        onChange={e => setFilter(e.target.value)}
      />
      <div className="dialog-branch-list gh-list">
        {state.pullRequestsLoading && (
          <div className="popover-empty">Loading…</div>
        )}
        {!state.pullRequestsLoading && prs.length === 0 && (
          <div className="popover-empty">
            {state.pullRequests.length === 0
              ? 'No open pull requests'
              : 'No matching pull requests'}
          </div>
        )}
        {prs.map(pr => (
          <div
            className="popover-item gh-row gh-row-clickable"
            key={pr.number}
            onClick={() => void store.openIssueDetail(pr.number)}
            role="button"
            tabIndex={0}
            onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                void store.openIssueDetail(pr.number)
              }
            }}
          >
            <span className="branch-line">
              <span className="branch-name">
                #{pr.number} — {pr.title.slice(0, 70)}
              </span>
              {pr.draft && <span className="badge">draft</span>}
              {pr.mergeable === true && <span className="badge">mergeable</span>}
              {pr.mergeable === false && (
                <span className="badge" title="The base branch has changes this PR does not">
                  out of date
                </span>
              )}
            </span>
            <small className="popover-path">
              {pr.author} · {pr.headRef} → {pr.baseRef} ·{' '}
              {relativeDate(pr.updatedAt)}
            </small>
            <span className="gh-row-actions">
              <button
                className="mini"
                disabled={state.busy !== null}
                title={`Fetch refs/pull/${pr.number}/head and check out ${pr.headRef}`}
                onClick={e => {
                  e.stopPropagation()
                  void store.checkoutPullRequest(pr)
                }}
              >
                Checkout
              </button>
              <button
                className="mini"
                title="Open this pull request on GitHub"
                onClick={e => {
                  e.stopPropagation()
                  openExternal(pr.htmlUrl)
                }}
              >
                View on GitHub
              </button>
            </span>
          </div>
        ))}
      </div>
      <span className="field-hint">
        Open pull requests, newest activity first. “Checkout” fetches the PR's
        head branch so you can run it locally.
      </span>
    </>
  )
}

export function PullRequestsDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()

  useEffect(() => {
    if (!state.pullRequestsOpen) return
  }, [state.pullRequestsOpen])

  if (!state.pullRequestsOpen) return null

  return (
    <Dialog
      title="Pull requests"
      onClose={() => store.setPullRequestsOpen(false)}
      width={640}
      footer={
        <>
          <button
            className="btn"
            disabled={state.pullRequestsLoading}
            onClick={() => void store.refreshPullRequests()}
          >
            Refresh
          </button>
          <button className="btn" onClick={() => store.setPullRequestsOpen(false)}>
            Close
          </button>
        </>
      }
    >
      <PullRequestList />
    </Dialog>
  )
}

/**
 * The dedicated Pulls desk tab (GD's pull-request tab): refreshes on open
 * and shows the shared list full-pane.
 */
export function PullRequestsView(): JSX.Element {
  const state = useStoreState()
  const store = useStore()

  useEffect(() => {
    if (
      state.pullRequests.length === 0 &&
      !state.pullRequestsLoading
    ) {
      void store.refreshPullRequests()
    }
  }, [state.pullRequests.length, state.pullRequestsLoading, store])

  return (
    <div className="desk-pane pulls-pane">
      <PullRequestList />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Issues
// ---------------------------------------------------------------------------

export function IssuesDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()
  const [filter, setFilter] = useState('')

  useEffect(() => {
    if (!state.issuesOpen) setFilter('')
  }, [state.issuesOpen])

  if (!state.issuesOpen) return null

  // ---------------------------------------------------------------------
  // Detail view (GD's issue/PR detail: rendered body + comments + comment
  // box with @mention completion from the repo's collaborators). It lives
  // in IssueDetailDialog so the Pulls tab can open PR details too.
  // ---------------------------------------------------------------------
  if (state.issueDetail !== null) return null

  const needle = filter.toLowerCase().trim()
  const issues = state.issues.filter(
    issue =>
      issue.title.toLowerCase().includes(needle) ||
      `#${issue.number}`.includes(needle)
  )

  return (
    <Dialog
      title="Issues"
      onClose={() => store.setIssuesOpen(false)}
      width={640}
      footer={
        <>
          <button
            className="btn"
            disabled={state.issuesLoading}
            onClick={() => void store.refreshIssues()}
          >
            Refresh
          </button>
          <button className="btn" onClick={() => store.setIssuesOpen(false)}>
            Close
          </button>
        </>
      }
    >
      <input
        className="popover-filter"
        autoFocus
        placeholder="Filter by title or number"
        value={filter}
        onChange={e => setFilter(e.target.value)}
      />
      <div className="dialog-branch-list gh-list">
        {state.issuesLoading && <div className="popover-empty">Loading…</div>}
        {!state.issuesLoading && issues.length === 0 && (
          <div className="popover-empty">
            {state.issues.length === 0 ? 'No open issues' : 'No matching issues'}
          </div>
        )}
        {issues.map(issue => (
          <div
            className="popover-item gh-row gh-row-clickable"
            key={issue.number}
            onClick={() => void store.openIssueDetail(issue.number)}
            role="button"
            tabIndex={0}
            onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                void store.openIssueDetail(issue.number)
              }
            }}
          >
            <span className="branch-line">
              <span className="branch-name">
                #{issue.number} — {issue.title.slice(0, 70)}
              </span>
              {issue.labels.slice(0, 3).map(label => (
                <span className="badge" key={label}>
                  {label.slice(0, 20)}
                </span>
              ))}
            </span>
            <small className="popover-path">
              {issue.author} · {relativeDate(issue.updatedAt)}
            </small>
            <span className="gh-row-actions">
              <button
                className="mini"
                title="Open this issue on GitHub"
                onClick={e => {
                  e.stopPropagation()
                  openExternal(issue.htmlUrl)
                }}
              >
                View on GitHub
              </button>
            </span>
          </div>
        ))}
      </div>
    </Dialog>
  )
}

/**
 * GD's issue/PR detail dialog (shared by the Issues list and the Pulls
 * tab): rendered body, comments, and a comment box with @mention
 * completion from the repo's collaborators.
 */
export function IssueDetailDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()
  const [comment, setComment] = useState('')
  const [mentionQuery, setMentionQuery] = useState<string | null>(null)

  useEffect(() => {
    setComment('')
    setMentionQuery(null)
  }, [state.issueDetail?.number])

  const detail = state.issueDetail
  if (detail === null) return null

  const suggestions =
    mentionQuery !== null
      ? filterMentionables(state.mentionables, mentionQuery)
      : []

  return (
    <Dialog
      title={`${detail.isPullRequest ? 'Pull request' : 'Issue'} #${detail.number}`}
      onClose={() => store.closeIssueDetail()}
      width={720}
      footer={
        <>
          <button className="btn" onClick={() => store.closeIssueDetail()}>
            Close
          </button>
          {detail.htmlUrl.length > 0 && (
            <button
              className="btn"
              onClick={() => openExternal(detail.htmlUrl)}
            >
              View on GitHub
            </button>
          )}
        </>
      }
    >
      <div className="issue-detail">
        <h3 className="issue-detail-title">
          {detail.title} <span className="badge">{detail.state}</span>
        </h3>
        <div className="issue-detail-meta">
          <span>
            {detail.author} opened this{' '}
            {detail.isPullRequest ? 'pull request' : 'issue'} ·{' '}
            {relativeDate(detail.createdAt)}
          </span>
        </div>
        {detail.body.trim().length > 0 ? (
          <div
            className="issue-detail-body md-body"
            dangerouslySetInnerHTML={{ __html: renderMarkdown(detail.body) }}
          />
        ) : (
          <p className="muted">No description provided.</p>
        )}
        <h4 className="issue-comments-heading">
          Comments ({detail.comments.length})
        </h4>
        <div className="issue-comments">
          {state.issueDetailBusy && detail.comments.length === 0 && (
            <div className="popover-empty">Loading…</div>
          )}
          {detail.comments.map((c, i) => (
            <div className="issue-comment" key={`${c.author}-${i}`}>
              <div className="issue-comment-meta">
                {c.author} · {relativeDate(c.createdAt)}
              </div>
              <div
                className="md-body"
                dangerouslySetInnerHTML={{ __html: renderMarkdown(c.body) }}
              />
            </div>
          ))}
        </div>
        <div className="issue-comment-box">
          <textarea
            value={comment}
            rows={3}
            placeholder="Leave a comment… (@ to mention)"
            aria-label="Comment"
            onChange={e => {
              const value = e.target.value
              setComment(value)
              const caret = e.target.selectionStart ?? value.length
              setMentionQuery(mentionCandidate(value, caret))
            }}
          />
          {suggestions.length > 0 && (
            <div className="mention-list" role="listbox">
              {suggestions.map(login => (
                <button
                  key={login}
                  className="mention-item"
                  onClick={() => {
                    setComment(c => c.replace(/@[A-Za-z0-9-]*$/, `@${login} `))
                    setMentionQuery(null)
                  }}
                >
                  @{login}
                </button>
              ))}
            </div>
          )}
          <div className="issue-comment-actions">
            <button
              className="btn primary"
              disabled={state.issueDetailBusy || comment.trim().length === 0}
              onClick={() => {
                void store.postIssueComment(detail.number, comment)
                setComment('')
                setMentionQuery(null)
              }}
            >
              Comment
            </button>
          </div>
        </div>
      </div>
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// Secret scanning alerts
// ---------------------------------------------------------------------------

export function SecretAlertsDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()

  if (!state.secretAlertsOpen) return null

  return (
    <Dialog
      title="Secret scanning alerts"
      onClose={() => store.setSecretAlertsOpen(false)}
      width={560}
      footer={
        <>
          <button
            className="btn"
            disabled={state.secretAlertsLoading}
            onClick={() => void store.refreshSecretAlerts()}
          >
            Refresh
          </button>
          <button
            className="btn"
            onClick={() => store.setSecretAlertsOpen(false)}
          >
            Close
          </button>
        </>
      }
    >
      <div className="dialog-branch-list gh-list">
        {state.secretAlertsLoading && (
          <div className="popover-empty">Loading…</div>
        )}
        {!state.secretAlertsLoading && state.secretAlerts.length === 0 && (
          <div className="popover-empty">No open secret scanning alerts</div>
        )}
        {state.secretAlerts.map(alert => (
          <div className="popover-item gh-row" key={alert.number}>
            <span className="branch-line">
              <span className="branch-name">
                #{alert.number} — {alert.secretType}
              </span>
              <span className="badge">{alert.state}</span>
            </span>
            <small className="popover-path">
              detected {relativeDate(alert.createdAt)}
            </small>
            {alert.htmlUrl !== null && (
              <span className="gh-row-actions">
                <button
                  className="mini"
                  title="Open this alert on GitHub"
                  onClick={() => openExternal(alert.htmlUrl!)}
                >
                  View on GitHub
                </button>
              </span>
            )}
          </div>
        ))}
      </div>
      <span className="field-hint">
        Requires secret scanning to be enabled for the repository (GitHub
        Advanced Security on private repos, free on public ones).
      </span>
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// Repository rules (rulesets)
// ---------------------------------------------------------------------------

export function RulesetsDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()

  if (!state.rulesetsOpen) return null

  return (
    <Dialog
      title="Repository rules"
      onClose={() => store.setRulesetsOpen(false)}
      width={560}
      footer={
        <>
          <button
            className="btn"
            disabled={state.rulesetsLoading}
            onClick={() => void store.refreshRulesets()}
          >
            Refresh
          </button>
          <button className="btn" onClick={() => store.setRulesetsOpen(false)}>
            Close
          </button>
        </>
      }
    >
      <div className="dialog-branch-list gh-list">
        {state.rulesetsLoading && (
          <div className="popover-empty">Loading…</div>
        )}
        {!state.rulesetsLoading && state.rulesets.length === 0 && (
          <div className="popover-empty">
            No rulesets configured on this repository
          </div>
        )}
        {state.rulesets.map(ruleset => (
          <div className="popover-item gh-row" key={ruleset.id}>
            <span className="branch-line">
              <span className="branch-name">{ruleset.name.slice(0, 60)}</span>
              <span className="badge">{ruleset.target}</span>
              <span
                className={`badge${ruleset.enforcement === 'active' ? '' : ' div quiet'}`}
              >
                {ruleset.enforcement}
              </span>
            </span>
          </div>
        ))}
      </div>
      <span className="field-hint">
        Rulesets decide which branches are protected and how they may be
        pushed or merged. When a push is rejected by a rule, GitHub explains
        it in the push output — adjust the ruleset on GitHub to change it.
      </span>
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// CI checks for a commit
// ---------------------------------------------------------------------------

function checkBadgeClass(conclusion: string | null, status: string): string {
  if (status !== 'completed') return 'check-badge pending'
  if (conclusion === 'success' || conclusion === 'neutral' || conclusion === 'skipped') {
    return 'check-badge success'
  }
  if (conclusion === 'failure' || conclusion === 'error' || conclusion === 'timed_out') {
    return 'check-badge failure'
  }
  return 'check-badge pending'
}

function checkBadgeText(conclusion: string | null, status: string): string {
  if (status !== 'completed') return status.replace('_', ' ')
  return conclusion ?? 'completed'
}

/**
 * GD's ui/secret-scanning/push-protection-error-dialog: a push rejected by
 * GitHub's push protection lists the secrets with their locations and a
 * bypass/exemption link.
 */
export function SecretScanPushDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()
  const secrets = state.secretScanPush

  if (secrets === null || secrets.length === 0) return null

  return (
    <Dialog
      title="Push blocked by secret scanning"
      width={560}
      onClose={() => store.closeSecretScanPush()}
      footer={
        <button className="btn" onClick={() => store.closeSecretScanPush()}>
          Close
        </button>
      }
    >
      <p>
        GitHub's push protection detected secrets in the commits you pushed.
        Remove them from the history, or bypass the block on GitHub:
      </p>
      {secrets.map(secret => (
        <div className="secret-scan-item" key={secret.bypassURL}>
          <strong>{secret.description}</strong>
          {secret.locations.map((loc, i) => (
            <div className="secret-scan-location muted" key={i}>
              {loc.path}:{loc.lineNumber} · {loc.commitSha.slice(0, 10)}
            </div>
          ))}
          <div className="test-row">
            <button
              className="btn"
              onClick={() => void call('openExternal', secret.bypassURL)}
            >
              {secret.requiresApproval
                ? 'Request an exemption…'
                : 'Bypass on GitHub…'}
            </button>
          </div>
        </div>
      ))}
      <p className="muted">
        If no bypass is offered, rewrite the secret out of the pushed commits
        (e.g. amend or git filter-repo) and push again.
      </p>
    </Dialog>
  )
}

export function ChecksDialog(): JSX.Element | null {
  const state = useStoreState()
  const store = useStore()

  if (!state.checksOpen) return null

  const sha = state.checksSha

  return (
    <Dialog
      title={sha !== null ? `Checks for ${sha.slice(0, 10)}` : 'Checks'}
      onClose={() => store.setChecksOpen(false)}
      width={560}
      footer={
        <>
          {sha !== null && (
            <button
              className="btn"
              disabled={state.checksLoading}
              onClick={() => void store.loadChecks(sha)}
            >
              Refresh
            </button>
          )}
          <button className="btn" onClick={() => store.setChecksOpen(false)}>
            Close
          </button>
        </>
      }
    >
      <div className="dialog-branch-list gh-list">
        {state.checksLoading && <div className="popover-empty">Loading…</div>}
        {!state.checksLoading && state.checks.length === 0 && (
          <div className="popover-empty">No check runs or statuses on this commit</div>
        )}
        {state.checks.map(check => (
          <div className="popover-item gh-row" key={check.name}>
            <span className="branch-line">
              <span className="branch-name">{check.name.slice(0, 60)}</span>
              <span className={checkBadgeClass(check.conclusion, check.status)}>
                {checkBadgeText(check.conclusion, check.status)}
              </span>
            </span>
            {check.htmlUrl !== null && (
              <span className="gh-row-actions">
                <button
                  className="mini"
                  title="Open the check run on GitHub"
                  onClick={() => openExternal(check.htmlUrl!)}
                >
                  Details
                </button>
              </span>
            )}
          </div>
        ))}
      </div>
    </Dialog>
  )
}