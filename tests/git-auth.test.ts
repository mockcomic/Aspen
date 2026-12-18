import { describe, expect, it } from 'vitest'
import {
  credentialApproveInput,
  isAuthFailure,
  parseGitHost
} from '../src/shared/git-auth'

describe('isAuthFailure', () => {
  it('matches the common git auth failures', () => {
    expect(
      isAuthFailure('fatal: Authentication failed for https://x/y.git')
    ).toBe(true)
    expect(isAuthFailure('Could not read Username for github.com')).toBe(true)
    expect(
      isAuthFailure('fatal: terminal prompts disabled')
    ).toBe(true)
    expect(isAuthFailure('Permission denied (publickey).')).toBe(true)
    expect(isAuthFailure('remote: Invalid username or password')).toBe(true)
    expect(isAuthFailure('HTTP 403: forbidden')).toBe(true)
  })

  it('leaves other failures alone', () => {
    expect(isAuthFailure('CONFLICT (content): merge conflict')).toBe(false)
    expect(isAuthFailure('error: failed to push some refs')).toBe(false)
    expect(isAuthFailure('Nothing to commit')).toBe(false)
    expect(isAuthFailure('')).toBe(false)
    expect(isAuthFailure('fatal: bad object abc403def')).toBe(false)
    expect(isAuthFailure('error: file size 14030')).toBe(false)
  })
})

describe('parseGitHost', () => {
  it('parses scp-style and URL-style remotes', () => {
    expect(parseGitHost('git@github.com:owner/repo.git')).toBe('github.com')
    expect(parseGitHost('https://github.com/owner/repo')).toBe('github.com')
    expect(parseGitHost('http://gitlab.example.com:8080/a/b.git')).toBe(
      'gitlab.example.com'
    )
    expect(parseGitHost('ssh://git@ssh.example.com:2222/x/y.git')).toBe(
      'ssh.example.com'
    )
    expect(parseGitHost('owner/repo')).toBeNull()
    expect(parseGitHost('')).toBeNull()
    expect(parseGitHost('   ')).toBeNull()
    expect(parseGitHost('C:/Users/dev/repo.git')).toBeNull()
    expect(parseGitHost('C:\\Users\\dev\\repo.git')).toBeNull()
  })
})

describe('credentialApproveInput', () => {
  it('builds the git-credential approve payload', () => {
    expect(
      credentialApproveInput('github.com', 'octocat', 's3cret')
    ).toBe('protocol=https\nhost=github.com\nusername=octocat\npassword=s3cret\n')
  })

  it('refuses a password that would add another credential record', () => {
    expect(() =>
      credentialApproveInput('github.com', 'octocat', 'sec\nhost=evil.com')
    ).toThrow(/newline/)
  })
})