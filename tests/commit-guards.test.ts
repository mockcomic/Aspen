import { describe, expect, it } from 'vitest'
import {
  GITHUB_FILE_LIMIT_MB,
  formatLargeFiles,
  isHookFailure
} from '../src/shared/commit-guards'

describe('isHookFailure', () => {
  it('matches hook mentions in git output', () => {
    expect(isHookFailure('error: could not read hooks/pre-commit')).toBe(true)
    expect(isHookFailure('.git/hooks/post-commit line 3: exit 1')).toBe(true)
    expect(isHookFailure('pre-commit hook exited with code 1')).toBe(true)
    expect(isHookFailure('commit-msg: missing Change-Id')).toBe(true)
  })

  it('matches bare hook script names', () => {
    expect(isHookFailure('prepare-commit-msg failed')).toBe(true)
    expect(isHookFailure('pre-push declined')).toBe(true)
  })

  it('leaves ordinary git errors to the toast', () => {
    expect(isHookFailure('Nothing to commit')).toBe(false)
    expect(isHookFailure('CONFLICT (content): Merge conflict in a.txt')).toBe(
      false
    )
    expect(isHookFailure('error: failed to push some refs')).toBe(false)
    expect(isHookFailure('')).toBe(false)
    expect(
      isHookFailure('failed to push some refs to https://github.com/acme/webhook')
    ).toBe(false)
  })
})

describe('formatLargeFiles', () => {
  it('renders one "path (NN MB)" line per file', () => {
    expect(
      formatLargeFiles([
        { path: 'assets/video.mp4', sizeMb: 152 },
        { path: 'assets/raw.bin', sizeMb: 101 }
      ])
    ).toBe('assets/video.mp4 (152 MB)\nassets/raw.bin (101 MB)')
    expect(formatLargeFiles([])).toBe('')
  })
})

describe('GITHUB_FILE_LIMIT_MB', () => {
  it('is GitHub\u2019s 100 MB per-file limit', () => {
    expect(GITHUB_FILE_LIMIT_MB).toBe(100)
  })
})