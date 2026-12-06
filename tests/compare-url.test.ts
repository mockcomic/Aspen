import { describe, expect, it } from 'vitest'
import {
  comparePreviewUrl,
  webRepositoryUrl
} from '../src/shared/git-auth'

describe('webRepositoryUrl', () => {
  it('parses scp-style remotes', () => {
    expect(webRepositoryUrl('git@github.com:owner/repo.git')).toEqual({
      host: 'github.com',
      ownerRepo: 'owner/repo'
    })
    // scp form treats everything after the colon as the path (no port);
    // the ssh:// form carries the port.
    expect(webRepositoryUrl('ssh://git@ssh.example.com:2222/x/y.git')).toEqual({
      host: 'ssh.example.com',
      ownerRepo: 'x/y'
    })
  })

  it('parses https remotes (with or without .git)', () => {
    expect(webRepositoryUrl('https://github.com/owner/repo')).toEqual({
      host: 'github.com',
      ownerRepo: 'owner/repo'
    })
    expect(webRepositoryUrl('https://ghe.example.com/team/repo.git/')).toEqual({
      host: 'ghe.example.com',
      ownerRepo: 'team/repo'
    })
  })

  it('returns null for unparseable remotes', () => {
    expect(webRepositoryUrl('')).toBeNull()
    expect(webRepositoryUrl('not a url')).toBeNull()
    expect(webRepositoryUrl('/local/path')).toBeNull()
  })
})

describe('comparePreviewUrl', () => {
  it('builds the pre-filled compare page for head vs base', () => {
    expect(
      comparePreviewUrl('git@github.com:owner/repo.git', 'feature/x', 'main')
    ).toBe(
      'https://github.com/owner/repo/compare/main...feature%2Fx?expand=1'
    )
  })

  it('falls back to main for an empty base', () => {
    expect(
      comparePreviewUrl('https://github.com/owner/repo', 'f', '')
    ).toBe('https://github.com/owner/repo/compare/main...f?expand=1')
  })

  it('returns null without a remote, head, or browsable form', () => {
    expect(comparePreviewUrl(null, 'f', 'main')).toBeNull()
    expect(comparePreviewUrl('git@github.com:o/r.git', '', 'main')).toBeNull()
    expect(comparePreviewUrl('git@github.com:o/r.git', '(detached)', 'main')).toBeNull()
    expect(comparePreviewUrl('/local/path', 'f', 'main')).toBeNull()
  })
})