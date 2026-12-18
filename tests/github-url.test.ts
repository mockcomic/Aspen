import { describe, expect, it } from 'vitest'
import {
  branchUrl,
  commitUrl,
  compareUrl,
  newIssueUrl,
  pullRequestUrl,
  toWebRepository
} from '../src/main/git/github-url'

describe('toWebRepository', () => {
  it('maps scp-like ssh remotes', () => {
    expect(toWebRepository('git@github.com:owner/repo.git')).toEqual({
      webUrl: 'https://github.com/owner/repo',
      host: 'github.com',
      path: 'owner/repo'
    })
  })

  it('maps https remotes and strips .git', () => {
    expect(toWebRepository('https://github.com/owner/repo.git')).toMatchObject({
      webUrl: 'https://github.com/owner/repo'
    })
    expect(toWebRepository('https://github.com/owner/repo/')).toMatchObject({
      webUrl: 'https://github.com/owner/repo'
    })
  })

  it('maps ssh:// and git:// URLs with a user', () => {
    expect(toWebRepository('ssh://git@gitlab.example.com/team/project.git')).toMatchObject({
      webUrl: 'https://gitlab.example.com/team/project'
    })
    expect(toWebRepository('git://github.com/o/r')).toMatchObject({
      webUrl: 'https://github.com/o/r'
    })
  })

  it('keeps nested groups', () => {
    expect(toWebRepository('git@host.example:group/sub/project.git')).toMatchObject({
      webUrl: 'https://host.example/group/sub/project'
    })
  })

  it('keeps a plain-http LAN scheme and a non-default port', () => {
    expect(toWebRepository('http://nas.local:3000/owner/repo.git')).toEqual({
      webUrl: 'http://nas.local:3000/owner/repo',
      host: 'nas.local',
      path: 'owner/repo'
    })
  })

  it('drops default web ports and browses ssh and git remotes over https', () => {
    expect(toWebRepository('http://nas.local:80/owner/repo.git')).toMatchObject({
      webUrl: 'http://nas.local/owner/repo'
    })
    expect(
      toWebRepository('https://nas.local:443/owner/repo.git')
    ).toMatchObject({
      webUrl: 'https://nas.local/owner/repo'
    })
    expect(
      toWebRepository('ssh://git@nas.local:2222/owner/repo.git')
    ).toMatchObject({
      webUrl: 'https://nas.local/owner/repo'
    })
  })

  it('rejects null, empty, bare and local paths', () => {
    expect(toWebRepository(null)).toBeNull()
    expect(toWebRepository('   ')).toBeNull()
    expect(toWebRepository('not a url at all')).toBeNull()
    expect(toWebRepository('/tmp/local/repo')).toBeNull()
    expect(toWebRepository('git@host:project')).toBeNull()
  })
})

describe('web URLs', () => {
  const repo = toWebRepository('git@github.com:owner/repo.git')!

  it('builds commit, branch and compare URLs', () => {
    expect(commitUrl(repo, 'deadbeef')).toBe(
      'https://github.com/owner/repo/commit/deadbeef'
    )
    expect(branchUrl(repo, 'feature/my-thing')).toBe(
      'https://github.com/owner/repo/tree/feature/my-thing'
    )
    expect(compareUrl(repo, 'main', 'feature/x')).toBe(
      'https://github.com/owner/repo/compare/main...feature/x'
    )
  })

  it('uses GitLab paths for a gitlab host', () => {
    const lab = toWebRepository('https://gitlab.com/group/project.git')!
    expect(commitUrl(lab, 'abc')).toBe('https://gitlab.com/group/project/-/commit/abc')
    expect(branchUrl(lab, 'feature')).toBe('https://gitlab.com/group/project/-/tree/feature')
    expect(pullRequestUrl(lab, 'main', { branch: 'feature' })).toBe(
      'https://gitlab.com/group/project/-/merge_requests/new?merge_request%5Bsource_branch%5D=feature&merge_request%5Btarget_branch%5D=main'
    )
    expect(newIssueUrl(lab)).toBe('https://gitlab.com/group/project/-/issues/new')
    expect(newIssueUrl(repo)).toBe('https://github.com/owner/repo/issues/new')
  })
})

describe('pullRequestUrl', () => {
  const parent = toWebRepository('git@github.com:parent/repo.git')!

  it('opens the same-repo compare with the form expanded', () => {
    expect(pullRequestUrl(parent, 'main', { branch: 'feature/x' })).toBe(
      'https://github.com/parent/repo/compare/main...feature/x?expand=1'
    )
  })

  it('spells a fork head as user:repo:branch with literal colons', () => {
    expect(
      pullRequestUrl(parent, 'main', {
        branch: 'feature',
        forkOwner: 'octo',
        forkName: 'repo'
      })
    ).toBe('https://github.com/parent/repo/compare/main...octo:repo:feature?expand=1')
  })

  it('keeps fork branch slashes path-like and still encodes URL-awkward refs', () => {
    expect(
      pullRequestUrl(parent, 'main', {
        branch: 'fix/bug#1',
        forkOwner: 'octo',
        forkName: 'repo'
      })
    ).toBe('https://github.com/parent/repo/compare/main...octo:repo:fix/bug%231?expand=1')
  })

  it('targets the base repository — the parent, not the fork', () => {
    const fork = toWebRepository('https://github.com/octo/repo.git')!
    expect(
      pullRequestUrl(fork, 'main', { branch: 'feature' }).startsWith(
        'https://github.com/octo/repo/compare/'
      )
    ).toBe(true)
  })
})

describe('pullRequestUrl providers', () => {
  it('builds a GitLab merge-request URL with source and target branches', () => {
    const gl = toWebRepository('git@gitlab.com:owner/repo.git')!
    expect(pullRequestUrl(gl, 'main', { branch: 'feature/x' })).toBe(
      'https://gitlab.com/owner/repo/-/merge_requests/new' +
        '?merge_request%5Bsource_branch%5D=feature%2Fx&merge_request%5Btarget_branch%5D=main'
    )
  })

  it('opens the Bitbucket pull-request form on the base repository', () => {
    const bb = toWebRepository('git@bitbucket.org:owner/repo.git')!
    expect(pullRequestUrl(bb, 'main', { branch: 'feature/x' })).toBe(
      'https://bitbucket.org/owner/repo/pull-requests/'
    )
  })

  it('builds a Gitea compare URL, with a literal colon for a fork head', () => {
    const cg = toWebRepository('git@codeberg.org:owner/repo.git')!
    expect(pullRequestUrl(cg, 'main', { branch: 'feature/x' })).toBe(
      'https://codeberg.org/owner/repo/compare/main...feature/x?expand=1'
    )
    expect(
      pullRequestUrl(cg, 'main', {
        branch: 'feature',
        forkOwner: 'octo',
        forkName: 'repo'
      })
    ).toBe('https://codeberg.org/owner/repo/compare/main...octo/repo:feature?expand=1')
  })

  it('uses the Gitea compare format for a LAN host when the provider hint is gitea', () => {
    const nas = toWebRepository('http://nas.local:3000/owner/repo.git')!
    expect(pullRequestUrl(nas, 'main', { branch: 'feature/x' }, 'gitea')).toBe(
      'http://nas.local:3000/owner/repo/compare/main...feature/x?expand=1'
    )
    expect(
      pullRequestUrl(
        nas,
        'main',
        { branch: 'feature', forkOwner: 'octo', forkName: 'repo' },
        'gitea'
      )
    ).toBe('http://nas.local:3000/owner/repo/compare/main...octo/repo:feature?expand=1')
  })
})
