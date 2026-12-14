import { describe, expect, it } from 'vitest'
import { appendTrailers, buildCoAuthorTrailers, parseCoAuthorTrailers } from '../src/shared/trailers'

describe('buildCoAuthorTrailers', () => {
  it('builds one trailer line per author', () => {
    expect(
      buildCoAuthorTrailers([
        { name: 'Ada Lovelace', email: 'ada@example.com' },
        { name: 'Grace Hopper', email: 'grace@navy.mil' }
      ])
    ).toBe(
      'Co-authored-by: Ada Lovelace <ada@example.com>\n' +
        'Co-authored-by: Grace Hopper <grace@navy.mil>'
    )
  })

  it('trims, dedupes case-insensitively and skips incomplete entries', () => {
    expect(
      buildCoAuthorTrailers([
        { name: '  Ada  ', email: ' ada@example.com ' },
        { name: 'ada', email: 'ADA@example.com' },
        { name: '', email: 'x@example.com' },
        { name: 'No Email', email: '   ' }
      ])
    ).toBe('Co-authored-by: Ada <ada@example.com>')
    expect(buildCoAuthorTrailers([])).toBe('')
  })
})

describe('appendTrailers', () => {
  it('appends with a blank-line separator', () => {
    expect(
      appendTrailers('Summary\n\nBody text', 'Co-authored-by: Ada <ada@example.com>')
    ).toBe(
      'Summary\n\nBody text\n\nCo-authored-by: Ada <ada@example.com>'
    )
  })

  it('appends to an empty message', () => {
    expect(appendTrailers('', 'Co-authored-by: Ada <ada@example.com>')).toBe(
      'Co-authored-by: Ada <ada@example.com>'
    )
  })

  it('returns the message unchanged for an empty or fully duplicated block', () => {
    const msg = 'Summary\n\nCo-authored-by: Ada <ada@example.com>'
    expect(appendTrailers(msg, '')).toBe(msg)
    expect(appendTrailers(msg, 'Co-authored-by: Ada <ada@example.com>')).toBe(msg)
    expect(
      appendTrailers(msg, 'Co-authored-by: ada <ADA@example.com>')
    ).toBe(msg)
  })

  it('adds only the fresh trailers when partially duplicated', () => {
    expect(
      appendTrailers(
        'Summary\n\nCo-authored-by: Ada <ada@example.com>',
        'Co-authored-by: Ada <ada@example.com>\nCo-authored-by: Grace <grace@example.com>'
      )
    ).toBe(
      'Summary\n\nCo-authored-by: Ada <ada@example.com>\n\nCo-authored-by: Grace <grace@example.com>'
    )
  })
})

describe('parseCoAuthorTrailers', () => {
  it('parses existing trailers in message order, deduplicated', () => {
    expect(
      parseCoAuthorTrailers(
        'Summary\n\nBody\n\nCo-authored-by: Ada <ada@example.com>\nco-authored-by: Grace <grace@example.com>\nCo-authored-by: Ada <ada@example.com>'
      )
    ).toEqual([
      { name: 'Ada', email: 'ada@example.com' },
      { name: 'Grace', email: 'grace@example.com' }
    ])
  })

  it('ignores messages without trailers', () => {
    expect(parseCoAuthorTrailers('Just a summary')).toEqual([])
    expect(parseCoAuthorTrailers('')).toEqual([])
  })
})