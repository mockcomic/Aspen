import { describe, expect, it } from 'vitest'
import {
  countLineMatches,
  escapeRegExp,
  markMatchesInHtml
} from '../src/renderer/src/diff-parse'

describe('escapeRegExp', () => {
  it('escapes regex metacharacters', () => {
    expect(escapeRegExp('a.b*c')).toBe('a\\.b\\*c')
    expect(escapeRegExp('(x+y)[z]')).toBe('\\(x\\+y\\)\\[z\\]')
  })
})

describe('markMatchesInHtml', () => {
  it('marks every case-insensitive occurrence outside tags', () => {
    expect(markMatchesInHtml('foo <span>bar foo</span>', 'foo')).toBe(
      '<mark>foo</mark> <span>bar <mark>foo</mark></span>'
    )
    expect(markMatchesInHtml('Foo fOO foo', 'foo')).toBe(
      '<mark>Foo</mark> <mark>fOO</mark> <mark>foo</mark>'
    )
  })

  it('treats the query as a literal, not a regex', () => {
    expect(markMatchesInHtml('a.c and a.c', 'a.c')).toBe(
      '<mark>a.c</mark> and <mark>a.c</mark>'
    )
    expect(markMatchesInHtml('abc', 'a.c')).toBe('abc')
  })

  it('returns the html unchanged for empty queries', () => {
    expect(markMatchesInHtml('<b>x</b>', '')).toBe('<b>x</b>')
    expect(markMatchesInHtml('<b>x</b>', '   ')).toBe('<b>x</b>')
  })

  it('keeps entity-heavy highlighted html intact', () => {
    const html =
      '<span class="tok">const</span> <span class="tok">x</span> = context'
    expect(markMatchesInHtml(html, 'context')).toBe(
      '<span class="tok">const</span> <span class="tok">x</span> = <mark>context</mark>'
    )
  })
})

describe('countLineMatches', () => {
  it('counts non-overlapping occurrences case-insensitively', () => {
    expect(countLineMatches('aa aa', 'aa')).toBe(2)
    expect(countLineMatches('aaa', 'aa')).toBe(1)
    expect(countLineMatches('Foo bar', 'foo')).toBe(1)
    expect(countLineMatches('nothing here', 'foo')).toBe(0)
    expect(countLineMatches('anything', '  ')).toBe(0)
    expect(countLineMatches('anything', '')).toBe(0)
  })
})