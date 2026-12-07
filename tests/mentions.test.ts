import { describe, expect, it } from 'vitest'
import {
  filterMentionables,
  mentionCandidate
} from '../src/shared/mentions'

describe('mentionCandidate', () => {
  it('extracts the @word being typed at the caret', () => {
    expect(mentionCandidate('hey @mo', 7)).toBe('mo')
    expect(mentionCandidate('thanks @octocat!', 15)).toBe('octocat')
    expect(mentionCandidate('no mention here', 5)).toBeNull()
    expect(mentionCandidate('@', 1)).toBe('')
  })
})

describe('filterMentionables', () => {
  const people = ['octocat', 'mona', 'hubot', 'defunkt']

  it('matches prefixes case-insensitively and caps at 8', () => {
    expect(filterMentionables(people, 'mo')).toEqual(['mona'])
    expect(filterMentionables(people, 'o').length).toBeLessThanOrEqual(8)
  })

  it('returns everything for an empty query (capped)', () => {
    const many = Array.from({ length: 20 }, (_, i) => `user${i}`)
    expect(filterMentionables(many, '').length).toBe(8)
  })
})