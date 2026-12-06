import { describe, expect, it } from 'vitest'
import {
  applyEmojiShortcode,
  buildEmojiDb,
  emojiShortcodeAt,
  filterEmojiDb
} from '../src/shared/emoji'

const RAW = [
  {
    emoji: '😄',
    aliases: ['smile'],
    tags: ['happy', 'joy']
  },
  {
    emoji: '🚀',
    aliases: ['rocket'],
    tags: ['ship']
  },
  {
    // GitHub custom emoji without a unicode glyph — skipped.
    aliases: ['shipit'],
    tags: ['deploy']
  },
  null,
  { emoji: '' }
]

describe('buildEmojiDb', () => {
  it('flattens aliases + tags into shortcodes, skipping glyph-less entries', () => {
    const db = buildEmojiDb(RAW)
    expect(db.length).toBe(2)
    expect(db[0]).toEqual({
      emoji: '😄',
      shortcodes: ['smile', 'happy', 'joy']
    })
    expect(db[1]?.shortcodes).toEqual(['rocket', 'ship'])
  })
})

describe('emojiShortcodeAt', () => {
  it('extracts the :word token at the caret (closing colon optional)', () => {
    expect(emojiShortcodeAt('fix :smi', 9)).toBe('smi')
    expect(emojiShortcodeAt('fix :smile: done', 11)).toBe('smile')
    expect(emojiShortcodeAt('no token here', 5)).toBeNull()
    expect(emojiShortcodeAt(':', 1)).toBe('')
  })
})

describe('filterEmojiDb', () => {
  it('matches shortcode substrings and caps the list', () => {
    const db = buildEmojiDb(RAW)
    expect(filterEmojiDb(db, 'smi').map(e => e.emoji)).toEqual(['😄'])
    expect(filterEmojiDb(db, 'ship').map(e => e.emoji)).toEqual(['🚀'])
    expect(filterEmojiDb(db, '', 1).length).toBe(1)
  })
})

describe('applyEmojiShortcode', () => {
  it('replaces the :word token with the glyph and moves the caret', () => {
    const text = 'add :smi feature'
    const applied = applyEmojiShortcode(text, 8, '😄')
    expect(applied.text).toBe('add 😄 feature')
    // The caret lands after the glyph (UTF-16 units: 😄 is 2).
    expect(applied.caret).toBe(6)
  })

  it('leaves text untouched outside a token', () => {
    const applied = applyEmojiShortcode('plain text', 5, '😄')
    expect(applied.text).toBe('plain text')
  })
})