import { describe, expect, it } from 'vitest'
import { parseReflog } from '../src/shared/reflog'

describe('parseReflog', () => {
  it('parses git reflog --date=iso output', () => {
    const stdout = [
      'a1b2c3d HEAD@{2024-01-02 10:00:00 -0800}: commit: add parser',
      'e4f5a6b HEAD@{2024-01-01 09:30:00 -0800}: commit (amend): fix typo',
      'c7d8e9f HEAD@{2024-01-01 09:00:00 -0800}: checkout: moving from main to feature'
    ].join('\n')
    const entries = parseReflog(stdout)
    expect(entries).toHaveLength(3)
    expect(entries[0]).toEqual({
      sha: 'a1b2c3d',
      ref: 'HEAD@{2024-01-02 10:00:00 -0800}',
      message: 'commit: add parser'
    })
    expect(entries[1]?.message).toBe('commit (amend): fix typo')
    expect(entries[2]?.message).toContain('checkout: moving from main')
  })

  it('skips blank and malformed lines', () => {
    const stdout = [
      '',
      'garbage line',
      'a1b2c3d HEAD@{0}: reset: moving to HEAD~1',
      'short HEAD@{0}: x'
    ].join('\n')
    const entries = parseReflog(stdout)
    expect(entries).toHaveLength(1)
    expect(entries[0]?.sha).toBe('a1b2c3d')
  })

  it('returns nothing for empty output', () => {
    expect(parseReflog('')).toEqual([])
    expect(parseReflog('\n\n')).toEqual([])
  })

  it('keeps SHA-256 entries and Windows line endings', () => {
    const sha = 'a'.repeat(64)
    const stdout = `${sha} HEAD@{0}: commit: sha256\r\n`
    expect(parseReflog(stdout)).toEqual([
      { sha, ref: 'HEAD@{0}', message: 'commit: sha256' }
    ])
  })
})