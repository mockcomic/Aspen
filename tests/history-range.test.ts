import { describe, expect, it } from 'vitest'
import { rewriteRange } from '../src/main/git/history-ops'

const log = [
  { sha: 'fourth', summary: 'fourth' },
  { sha: 'third', summary: 'third' },
  { sha: 'second', summary: 'second' },
  { sha: 'first', summary: 'first' }
]

describe('rewriteRange', () => {
  it('keeps every commit from HEAD through the oldest selected one', () => {
    const range = rewriteRange(log, 1)
    expect(range.lastRetained).toBe('second')
    expect(range.commits.map(c => c.sha)).toEqual(['fourth', 'third'])
  })

  it('rewrites from the root when the oldest commit is the root', () => {
    const range = rewriteRange(log, 3)
    expect(range.lastRetained).toBeNull()
    expect(range.commits.map(c => c.sha)).toEqual(['fourth', 'third', 'second', 'first'])
  })
})
