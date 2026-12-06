import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { execGit } from '../src/main/git/exec'
import { getStatus } from '../src/main/git/status'
import {
  checkoutPullRequest,
  mapCheckRuns,
  mapIssues,
  mapPullRequest,
  mapSecretAlerts
} from '../src/main/github-api'
import type { PullRequestInfo } from '../src/shared/models'

beforeAll(() => {
  process.env['GIT_CONFIG_GLOBAL'] = join(
    tmpdir(),
    'aspen-gh-no-global-config'
  )
  process.env['GIT_CONFIG_SYSTEM'] = join(
    tmpdir(),
    'aspen-gh-no-system-config'
  )
})

const dirs: string[] = []

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// Pure mappers
// ---------------------------------------------------------------------------

describe('mapPullRequest', () => {
  it('maps a full pull request record', () => {
    const pr = mapPullRequest({
      number: 42,
      title: 'Add worktrees',
      html_url: 'https://github.com/o/r/pull/42',
      user: { login: 'octocat' },
      head: {
        ref: 'feature/wt',
        repo: { full_name: 'octocat/r', clone_url: 'https://github.com/octocat/r.git' }
      },
      base: { ref: 'main' },
      draft: false,
      updated_at: '2026-12-01T00:00:00Z',
      mergeable: true
    })
    expect(pr).toEqual({
      number: 42,
      title: 'Add worktrees',
      author: 'octocat',
      headRef: 'feature/wt',
      headRepoFullName: 'octocat/r',
      headCloneUrl: 'https://github.com/octocat/r.git',
      baseRef: 'main',
      htmlUrl: 'https://github.com/o/r/pull/42',
      draft: false,
      updatedAt: '2026-12-01T00:00:00Z',
      mergeable: true
    })
  })

  it('keeps mergeable tri-state (null while GitHub computes)', () => {
    const base = {
      number: 1,
      title: 't',
      html_url: 'u',
      head: { ref: 'b', repo: { full_name: 'o/r' } },
      base: { ref: 'main' }
    }
    expect(mapPullRequest({ ...base, mergeable: null })?.mergeable).toBeNull()
    expect(mapPullRequest({ ...base, mergeable: false })?.mergeable).toBe(false)
    expect(mapPullRequest({ ...base })?.mergeable).toBeNull()
  })

  it('rejects incomplete records', () => {
    expect(mapPullRequest(null)).toBeNull()
    expect(mapPullRequest({ number: 1 })).toBeNull()
    expect(mapPullRequest({ number: 1, title: 't', html_url: 'u' })).toBeNull()
    expect(
      mapPullRequest({
        number: 1,
        title: 't',
        html_url: 'u',
        head: { repo: { full_name: 'o/r' } }
      })
    ).toBeNull()
  })
})

describe('mapCheckRuns', () => {
  it('merges check runs and legacy statuses, failures first', () => {
    const runs = mapCheckRuns(
      {
        check_runs: [
          {
            name: 'build',
            status: 'completed',
            conclusion: 'success',
            html_url: 'https://example.test/build'
          },
          {
            name: 'lint',
            status: 'in_progress',
            conclusion: null,
            html_url: null
          }
        ]
      },
      {
        state: 'failure',
        contexts: [
          {
            context: 'legacy/deploy',
            state: 'failure',
            target_url: 'https://example.test/deploy'
          }
        ]
      }
    )
    expect(runs.map(r => r.name)).toEqual(['legacy/deploy', 'lint', 'build'])
    expect(runs[0]).toMatchObject({
      status: 'completed',
      conclusion: 'failure',
      htmlUrl: 'https://example.test/deploy'
    })
    expect(runs[1]).toMatchObject({ status: 'in_progress', conclusion: null })
    expect(runs[2]).toMatchObject({ conclusion: 'success' })
  })

  it('handles empty and missing payloads', () => {
    expect(mapCheckRuns(null, null)).toEqual([])
    expect(mapCheckRuns({ check_runs: [] }, { contexts: [] })).toEqual([])
  })
})

describe('mapIssues', () => {
  it('drops pull requests and maps labels', () => {
    const issues = mapIssues([
      {
        number: 3,
        title: 'Bug',
        html_url: 'https://github.com/o/r/issues/3',
        user: { login: 'octocat' },
        updated_at: '2026-12-01T00:00:00Z',
        labels: [{ name: 'bug' }, { name: 'p1' }]
      },
      {
        number: 4,
        title: 'A PR pretending to be an issue',
        html_url: 'https://github.com/o/r/pull/4',
        pull_request: { url: 'https://api.github.com/repos/o/r/pulls/4' }
      }
    ])
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({
      number: 3,
      title: 'Bug',
      author: 'octocat',
      labels: ['bug', 'p1']
    })
  })

  it('tolerates missing users and labels', () => {
    const issues = mapIssues([
      { number: 5, title: 't', html_url: 'u' }
    ])
    expect(issues[0]).toMatchObject({ author: 'unknown', labels: [] })
  })
})

describe('mapSecretAlerts', () => {
  it('maps alert records', () => {
    const alerts = mapSecretAlerts([
      {
        number: 9,
        secret_type: 'github_personal_access_token',
        state: 'open',
        html_url: 'https://github.com/o/r/security/secret-scanning/9',
        created_at: '2026-11-30T00:00:00Z'
      }
    ])
    expect(alerts).toEqual([
      {
        number: 9,
        secretType: 'github_personal_access_token',
        state: 'open',
        htmlUrl:
          'https://github.com/o/r/security/secret-scanning/9',
        createdAt: '2026-11-30T00:00:00Z'
      }
    ])
    expect(mapSecretAlerts(null)).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// checkoutPullRequest against a local "remote"
// ---------------------------------------------------------------------------

function pullRequestFixture(
  number: number,
  headRef: string,
  headCloneUrl: string | null
): PullRequestInfo {
  return {
    number,
    title: `PR ${number}`,
    author: 'octocat',
    headRef,
    headRepoFullName: 'o/r',
    headCloneUrl,
    baseRef: 'main',
    htmlUrl: `https://github.com/o/r/pull/${number}`,
    draft: false,
    updatedAt: '2026-12-01T00:00:00Z',
    mergeable: true
  }
}

async function setupRemoteWithPrRef(): Promise<{
  bare: string
  work: string
  prSha: string
}> {
  const bare = tempDir('aspen-gh-bare-')
  const work = tempDir('aspen-gh-work-')
  await execGit(['init', '-q', '--bare', '-b', 'main', bare], { cwd: bare })
  await execGit(['init', '-q', '-b', 'main', work], { cwd: work })
  await execGit(['config', 'user.name', 'Aspen Test'], { cwd: work })
  await execGit(['config', 'user.email', 'test@example.com'], { cwd: work })
  writeFileSync(join(work, 'a.txt'), 'base\n', 'utf8')
  await execGit(['add', '-A'], { cwd: work })
  await execGit(['commit', '-q', '-m', 'base'], { cwd: work })
  await execGit(['remote', 'add', 'origin', bare], { cwd: work })
  await execGit(['push', '-q', 'origin', 'main'], { cwd: work })
  // The PR head commit lives on a branch in the "remote".
  writeFileSync(join(work, 'a.txt'), 'pr head\n', 'utf8')
  await execGit(['add', '-A'], { cwd: work })
  await execGit(['commit', '-q', '-m', 'pr head'], { cwd: work })
  const prSha = (
    await execGit(['rev-parse', 'HEAD'], { cwd: work })
  ).stdout.trim()
  await execGit(['push', '-q', 'origin', 'HEAD:refs/heads/feature/pr'], {
    cwd: work
  })
  // Publish the pull ref the way GitHub does.
  await execGit(['update-ref', 'refs/pull/7/head', prSha], { cwd: bare })
  // Reset the working repo back to base so the checkout is meaningful.
  await execGit(['checkout', '-q', '-B', 'main', 'HEAD~1'], { cwd: work })
  return { bare, work, prSha }
}

describe('checkoutPullRequest', () => {
  it('fetches refs/pull/<n>/head and checks the head branch out', async () => {
    const { bare, work, prSha } = await setupRemoteWithPrRef()
    const pr = pullRequestFixture(7, 'feature/pr', bare)
    const result = await checkoutPullRequest(work, pr)
    expect(result.branch).toBe('feature/pr')
    expect(result.number).toBe(7)
    const status = await getStatus(work)
    expect(status.branch).toBe('feature/pr')
    expect(status.detached).toBe(false)
    const head = (
      await execGit(['rev-parse', 'HEAD'], { cwd: work })
    ).stdout.trim()
    expect(head).toBe(prSha)
  })

  it('checks out an existing local branch without resetting it', async () => {
    const { bare, work } = await setupRemoteWithPrRef()
    // A local branch with the PR's name already exists at the base commit.
    await execGit(['checkout', '-q', '-b', 'feature/pr'], { cwd: work })
    const baseSha = (
      await execGit(['rev-parse', 'HEAD'], { cwd: work })
    ).stdout.trim()
    const pr = pullRequestFixture(7, 'feature/pr', bare)
    await checkoutPullRequest(work, pr)
    const status = await getStatus(work)
    expect(status.branch).toBe('feature/pr')
    const head = (
      await execGit(['rev-parse', 'HEAD'], { cwd: work })
    ).stdout.trim()
    expect(head).toBe(baseSha)
  })

  it('refuses when there is nothing to fetch from', async () => {
    const work = tempDir('aspen-gh-nowhere-')
    await execGit(['init', '-q', '-b', 'main', work], { cwd: work })
    const pr = pullRequestFixture(8, 'feature/x', null)
    await expect(checkoutPullRequest(work, pr)).rejects.toThrow(
      /no clone URL/
    )
  })
})