import type {
  CheckRunInfo,
  CheckoutResult,
  IssueComment,
  IssueDetail,
  IssueInfo,
  PullRequestInfo,
  RulesetInfo,
  SecretAlertInfo
} from '../shared/models'
import { accountRepoHost, coveringAccountForRemote, getAccountToken, listAccounts } from './accounts'
import { normalizeGitHubApiBase } from './providers/github'
import { listGiteaPullRequests } from './providers/gitea'
import { apiFetch, providerErrorMessage, str } from './providers/http'
import { execGit, GitExecError } from './git/exec'
import { execGitWithTokenRetry, getRemoteUrl } from './git/sync'
import { toWebRepository } from './git/github-url'

function authHeaders(token: string): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    Authorization: `Bearer ${token}`
  }
}

interface RepoContext {
  readonly apiBase: string
  readonly token: string

  readonly path: string
}

async function repoContext(repoPath: string): Promise<RepoContext> {
  const remoteUrl = await getRemoteUrl(repoPath)
  const web = toWebRepository(remoteUrl)
  if (web === null) {
    throw new Error(
      'No browsable URL for this repository — the origin remote is missing or not an http/ssh URL.'
    )
  }
  const accounts = (await listAccounts()).filter(a => a.provider === 'github')
  const wanted = web.host.toLowerCase()
  const account =
    accounts.find(a => accountRepoHost(a) === wanted) ?? accounts[0]
  if (account === undefined) {
    throw new Error(
      'Sign in to GitHub (Settings ▸ Accounts) to list pull requests, issues and checks.'
    )
  }
  const token = await getAccountToken(account)
  if (token === null) {
    throw new Error(
      `The GitHub account "${account.login}" has no usable token — reconnect it in Settings ▸ Accounts.`
    )
  }
  return {
    apiBase: normalizeGitHubApiBase(account.apiBase),
    token,
    path: web.path
  }
}

async function ghGet<T>(ctx: RepoContext, urlPath: string): Promise<T> {
  const res = await apiFetch(`${ctx.apiBase}${urlPath}`, {
    headers: authHeaders(ctx.token)
  })
  if (!res.ok) {
    if (res.status === 401) {
      throw new Error(
        'The GitHub token expired or was revoked — reconnect the account in Settings ▸ Accounts.'
      )
    }
    if (res.status === 404) {
      throw new Error(
        `GitHub returned 404 for ${urlPath} — the repository may be private to an account Aspen is not signed in with.`
      )
    }
    throw new Error(providerErrorMessage('GitHub', res))
  }
  return res.json as T
}

function asArray(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value)
    ? (value as Array<Record<string, unknown>>)
    : []
}

async function ghListPages(
  ctx: RepoContext,
  urlPath: string,
  perPage: number,
  maxPages: number
): Promise<Array<Record<string, unknown>>> {
  const out: Array<Record<string, unknown>> = []
  const join = urlPath.includes('?') ? '&' : '?'
  for (let page = 1; page <= maxPages; page += 1) {
    const batch = asArray(
      await ghGet<unknown>(
        ctx,
        `${urlPath}${join}per_page=${perPage}&page=${page}`
      )
    )
    out.push(...batch)
    if (batch.length < perPage) break
  }
  return out
}

export function mapPullRequest(value: unknown): PullRequestInfo | null {
  if (value === null || typeof value !== 'object') return null
  const json = value as Record<string, unknown>
  const number = typeof json.number === 'number' ? json.number : null
  const title = str(json.title)
  const htmlUrl = str(json.html_url)
  const head =
    json.head !== null && typeof json.head === 'object'
      ? (json.head as Record<string, unknown>)
      : null
  const headRef = head !== null ? str(head.ref) : null
  const headRepo =
    head !== null && head.repo !== null && typeof head.repo === 'object'
      ? (head.repo as Record<string, unknown>)
      : null
  const headRepoFullName = headRepo !== null ? str(headRepo.full_name) : null
  const base =
    json.base !== null && typeof json.base === 'object'
      ? (json.base as Record<string, unknown>)
      : null
  if (
    number === null ||
    title === null ||
    htmlUrl === null ||
    headRef === null ||
    headRepoFullName === null
  ) {
    return null
  }
  return {
    number,
    title,
    author:
      json.user !== null && typeof json.user === 'object'
        ? str((json.user as Record<string, unknown>).login) ?? 'unknown'
        : 'unknown',
    headRef,
    headRepoFullName,
    headCloneUrl: headRepo !== null ? str(headRepo.clone_url) : null,
    baseRef: base !== null ? str(base.ref) ?? '' : '',
    htmlUrl,
    draft: json.draft === true,
    updatedAt: str(json.updated_at) ?? '',
    mergeable:
      json.mergeable === true ? true : json.mergeable === false ? false : null
  }
}

export function mapCheckRuns(
  checkRunsValue: unknown,
  statusesValue: unknown
): CheckRunInfo[] {
  const byName = new Map<string, CheckRunInfo>()

  const statuses =
    statusesValue !== null && typeof statusesValue === 'object'
      ? (statusesValue as Record<string, unknown>)
      : null
  if (statuses !== null) {
    for (const entry of asArray(statuses.contexts)) {
      const context = str(entry.context)
      if (context === null) continue
      const state = str(entry.state) ?? 'pending'
      byName.set(context, {
        name: context,
        status: state === 'success' || state === 'failure' || state === 'error'
          ? 'completed'
          : 'in_progress',
        conclusion:
          state === 'success' || state === 'failure' || state === 'error'
            ? state
            : null,
        htmlUrl: str(entry.target_url)
      })
    }
  }

  const checkRuns =
    checkRunsValue !== null && typeof checkRunsValue === 'object'
      ? (checkRunsValue as Record<string, unknown>)
      : null
  const runs =
    checkRuns !== null && Array.isArray(checkRuns.check_runs)
      ? (checkRuns.check_runs as Array<Record<string, unknown>>)
      : []
  for (const entry of runs) {
    const name = str(entry.name)
    if (name === null) continue
    const status = str(entry.status) ?? 'queued'
    const conclusion = str(entry.conclusion)
    byName.set(name, {
      name,
      status,
      conclusion,
      htmlUrl: str(entry.html_url)
    })
  }

  const rank = (c: CheckRunInfo): number => {
    if (c.conclusion === 'failure' || c.conclusion === 'error') return 0
    if (c.status !== 'completed') return 1
    return 2
  }
  return Array.from(byName.values()).sort(
    (a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)
  )
}

export function mapIssues(value: unknown): IssueInfo[] {
  const issues: IssueInfo[] = []
  for (const entry of asArray(value)) {

    if (entry.pull_request !== undefined) continue
    const number = typeof entry.number === 'number' ? entry.number : null
    const title = str(entry.title)
    const htmlUrl = str(entry.html_url)
    if (number === null || title === null || htmlUrl === null) continue
    issues.push({
      number,
      title,
      author:
        entry.user !== null && typeof entry.user === 'object'
          ? str((entry.user as Record<string, unknown>).login) ?? 'unknown'
          : 'unknown',
      htmlUrl,
      updatedAt: str(entry.updated_at) ?? '',
      labels: Array.isArray(entry.labels)
        ? (entry.labels as Array<Record<string, unknown>>)
            .map(l => str(l.name))
            .filter((n): n is string => n !== null)
        : []
    })
  }
  return issues
}

export function mapSecretAlerts(value: unknown): SecretAlertInfo[] {
  const alerts: SecretAlertInfo[] = []
  for (const entry of asArray(value)) {
    const number = typeof entry.number === 'number' ? entry.number : null
    if (number === null) continue
    alerts.push({
      number,
      secretType: str(entry.secret_type) ?? 'unknown',
      state: str(entry.state) ?? 'open',
      htmlUrl: str(entry.html_url),
      createdAt: str(entry.created_at) ?? ''
    })
  }
  return alerts
}

export function mapRulesets(value: unknown): RulesetInfo[] {
  const rulesets: RulesetInfo[] = []
  for (const entry of asArray(value)) {
    const id = typeof entry.id === 'number' ? entry.id : null
    const name = str(entry.name)
    if (id === null || name === null) continue
    rulesets.push({
      id,
      name,
      target: str(entry.target) ?? 'branch',
      enforcement: str(entry.enforcement) ?? 'active'
    })
  }
  return rulesets
}

export async function listPullRequests(repoPath: string): Promise<PullRequestInfo[]> {
  const remoteUrl = await getRemoteUrl(repoPath)
  const account = await coveringAccountForRemote(remoteUrl)
  if (account !== null && account.provider === 'gitea') {
    const web = toWebRepository(remoteUrl)
    if (web === null) {
      throw new Error(
        'No browsable URL for this repository — the origin remote is missing or not an http/ssh URL.'
      )
    }
    const token = await getAccountToken(account)
    if (token === null) {
      throw new Error(
        `The Gitea account "${account.login}" has no usable token — reconnect it in Settings ▸ Accounts.`
      )
    }
    return listGiteaPullRequests(account.apiBase, token, web.path)
  }
  const ctx = await repoContext(repoPath)
  const body = await ghListPages(
    ctx,
    `/repos/${ctx.path}/pulls?state=open&sort=updated&direction=desc`,
    50,
    4
  )
  return body
    .map(mapPullRequest)
    .filter((pr): pr is PullRequestInfo => pr !== null)
}

export async function checkoutPullRequest(
  repoPath: string,
  pr: PullRequestInfo
): Promise<CheckoutResult> {
  const remoteUrl = await getRemoteUrl(repoPath)

  let fetchSource: string
  let credentialFor: string | null
  if (remoteUrl !== null && remoteUrl.length > 0) {
    fetchSource = 'origin'
    credentialFor = remoteUrl
  } else if (pr.headCloneUrl !== null && pr.headCloneUrl.length > 0) {
    fetchSource = pr.headCloneUrl
    credentialFor = pr.headCloneUrl
  } else {
    throw new Error(
      `Pull request #${pr.number} lives in ${pr.headRepoFullName}, which has no clone URL to fetch from.`
    )
  }

  try {
    await execGitWithTokenRetry(
      ['fetch', fetchSource, `+refs/pull/${pr.number}/head`],
      { cwd: repoPath, timeoutMs: 120_000 },
      credentialFor
    )
  } catch (err) {
    if (err instanceof GitExecError) {
      throw new Error(
        `Could not fetch pull request #${pr.number}: ${err.result.stderr.trim() || err.result.stdout.trim()}`
      )
    }
    throw err
  }

  const branch = pr.headRef
  const existing = await execGit(
    ['rev-parse', '--verify', '--quiet', '--end-of-options', `refs/heads/${branch}`],
    { cwd: repoPath, successExitCodes: new Set([0, 1]), timeoutMs: 10_000 }
  )
  if (existing.exitCode === 0) {
    await execGit(['checkout', '-q', branch], {
      cwd: repoPath,
      timeoutMs: 30_000
    })
  } else {
    await execGit(['checkout', '-q', '-b', branch, 'FETCH_HEAD'], {
      cwd: repoPath,
      timeoutMs: 30_000
    })
  }

  return { branch, number: pr.number, title: pr.title }
}

export async function getCheckRuns(
  repoPath: string,
  ref: string
): Promise<CheckRunInfo[]> {
  const ctx = await repoContext(repoPath)
  const encoded = encodeURIComponent(ref)
  let statuses: unknown = null
  try {
    statuses = await ghGet<unknown>(ctx, `/repos/${ctx.path}/commits/${encoded}/status`)
  } catch {

  }
  const runs: unknown[] = []
  for (let page = 1; page <= 10; page += 1) {
    const body = await ghGet<Record<string, unknown>>(
      ctx,
      `/repos/${ctx.path}/commits/${encoded}/check-runs?per_page=100&page=${page}`
    )
    const batch = Array.isArray(body.check_runs) ? body.check_runs : []
    runs.push(...batch)
    const total = typeof body.total_count === 'number' ? body.total_count : batch.length
    if (batch.length < 100 || runs.length >= total) break
  }
  return mapCheckRuns({ check_runs: runs }, statuses)
}

export async function listIssues(repoPath: string): Promise<IssueInfo[]> {
  const ctx = await repoContext(repoPath)
  const issues: IssueInfo[] = []
  for (let page = 1; page <= 10 && issues.length < 50; page += 1) {
    const batch = asArray(
      await ghGet<unknown>(
        ctx,
        `/repos/${ctx.path}/issues?state=open&per_page=50&sort=updated&direction=desc&page=${page}`
      )
    )
    issues.push(...mapIssues(batch))
    if (batch.length < 50) break
  }
  return issues.slice(0, 50)
}

async function ghPost<T>(
  ctx: RepoContext,
  urlPath: string,
  body: unknown
): Promise<T> {
  const res = await apiFetch(`${ctx.apiBase}${urlPath}`, {
    method: 'POST',
    headers: { ...authHeaders(ctx.token), 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  if (!res.ok) {
    if (res.status === 401) {
      throw new Error(
        'The GitHub token expired or was revoked — reconnect the account in Settings ▸ Accounts.'
      )
    }
    throw new Error(providerErrorMessage('GitHub', res))
  }
  return res.json as T
}

function loginOf(entry: unknown): string {
  if (entry === null || typeof entry !== 'object') return 'ghost'
  const login = (entry as Record<string, unknown>).login
  return typeof login === 'string' && login.length > 0 ? login : 'ghost'
}

export async function getIssueDetail(
  repoPath: string,
  number: number
): Promise<IssueDetail> {
  const ctx = await repoContext(repoPath)
  const issue = await ghGet<Record<string, unknown>>(
    ctx,
    `/repos/${ctx.path}/issues/${number}`
  )
  const reported =
    typeof issue.comments === 'number' && issue.comments > 0 ? issue.comments : 0
  const perPage = 100
  const lastPage = Math.max(1, Math.ceil(reported / perPage))
  const firstPage = reported === 0 ? 1 : Math.max(1, lastPage - 9)
  const commentRecords: Array<Record<string, unknown>> = []
  if (reported > 0) {
    for (let page = firstPage; page <= lastPage; page += 1) {
      const batch = asArray(
        await ghGet<unknown>(
          ctx,
          `/repos/${ctx.path}/issues/${number}/comments?per_page=${perPage}&page=${page}`
        )
      )
      commentRecords.push(...batch)
      if (batch.length < perPage) break
    }
  }
  return {
    number,
    title: str(issue.title) ?? `#${number}`,
    body: str(issue.body) ?? '',
    author: loginOf(issue.user),
    state: str(issue.state) ?? 'open',
    htmlUrl: str(issue.html_url) ?? '',
    createdAt: str(issue.created_at) ?? '',
    isPullRequest: issue.pull_request !== undefined,
    comments: commentRecords.map(comment => ({
      author: loginOf(
        comment !== null && typeof comment === 'object'
          ? (comment as Record<string, unknown>).user
          : null
      ),
      body:
        comment !== null && typeof comment === 'object'
          ? str((comment as Record<string, unknown>).body) ?? ''
          : '',
      createdAt:
        comment !== null && typeof comment === 'object'
          ? str((comment as Record<string, unknown>).created_at) ?? ''
          : ''
    }))
  }
}

export async function postIssueComment(
  repoPath: string,
  number: number,
  body: string
): Promise<IssueComment> {
  const ctx = await repoContext(repoPath)
  const created = await ghPost<Record<string, unknown>>(
    ctx,
    `/repos/${ctx.path}/issues/${number}/comments`,
    { body }
  )
  return {
    author: loginOf(created.user),
    body,
    createdAt: str(created.created_at) ?? ''
  }
}

export async function listMentionables(repoPath: string): Promise<string[]> {
  const ctx = await repoContext(repoPath)
  try {
    const body = await ghListPages(
      ctx,
      `/repos/${ctx.path}/collaborators`,
      100,
      10
    )
    return body
      .map(entry =>
        entry !== null && typeof entry === 'object'
          ? (entry as Record<string, unknown>).login
          : undefined
      )
      .filter((login): login is string => typeof login === 'string')
  } catch {
    return []
  }
}

export async function listSecretAlerts(
  repoPath: string
): Promise<SecretAlertInfo[]> {
  const ctx = await repoContext(repoPath)
  try {
    const body = await ghListPages(
      ctx,
      `/repos/${ctx.path}/secret-scanning/alerts?state=open`,
      100,
      10
    )
    return mapSecretAlerts(body)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (/404|403/.test(message)) {
      throw new Error(
        'Secret scanning is not enabled for this repository (or the signed-in account cannot see it).'
      )
    }
    throw err
  }
}

export async function listRulesets(repoPath: string): Promise<RulesetInfo[]> {
  const ctx = await repoContext(repoPath)
  try {
    const body = await ghListPages(ctx, `/repos/${ctx.path}/rulesets`, 100, 10)
    return mapRulesets(body)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (/404|403/.test(message)) {
      throw new Error(
        'Repository rules (rulesets) are not available for this repository or the signed-in account.'
      )
    }
    throw err
  }
}