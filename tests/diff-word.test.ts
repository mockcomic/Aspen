import { describe, expect, it } from 'vitest'
import { parseDiff, tokenizeForDiff } from '../src/renderer/src/diff-parse'

const DIFF = [
  'diff --git a/a.ts b/a.ts',
  'index 111..222 100644',
  '--- a/a.ts',
  '+++ b/a.ts',
  '@@ -1,3 +1,3 @@',
  ' context line',
  '-const value = 1',
  '+const value = 2',
  ' trailing'
].join('\n')

describe('parseDiff word-level annotation', () => {
  it('marks only the characters that actually differ', () => {
    const lines = parseDiff(DIFF)
    const del = lines.find(l => l.kind === 'del')
    const add = lines.find(l => l.kind === 'add')

    expect(del?.segments).toBeDefined()
    expect(add?.segments).toBeDefined()

    expect(del?.segments?.map(s => s.text).join('')).toBe('const value = 1')
    expect(add?.segments?.map(s => s.text).join('')).toBe('const value = 2')

    const changedDel = del?.segments?.filter(s => s.changed) ?? []
    expect(changedDel.map(s => s.text)).toEqual(['1'])
    const changedAdd = add?.segments?.filter(s => s.changed) ?? []
    expect(changedAdd.map(s => s.text)).toEqual(['2'])

    expect(del?.segments?.[0]).toEqual({ text: 'const value = ', changed: false })
  })

  it('leaves unpaired additions and deletions unannotated', () => {
    const lines = parseDiff(
      ['@@ -1,2 +1,3 @@', '-only removed', ' context', '+only added'].join('\n')
    )
    expect(lines.find(l => l.kind === 'del')?.segments).toBeUndefined()
    expect(lines.find(l => l.kind === 'add')?.segments).toBeUndefined()
  })

  it('tracks old/new line numbers across hunks', () => {
    const lines = parseDiff(DIFF)
    const add = lines.find(l => l.kind === 'add')
    const del = lines.find(l => l.kind === 'del')
    expect(del?.oldNo).toBe(2)
    expect(add?.newNo).toBe(2)
  })

  it('collapses a binary diff to its meta lines', () => {
    const lines = parseDiff(
      'diff --git a/x.png b/x.png\nindex 3..4 100644\nBinary files a/x.png and b/x.png differ\n'
    )
    expect(lines.every(l => l.kind === 'meta' || l.kind === 'warning')).toBe(true)
  })
})

describe('tokenizeForDiff', () => {
  it('splits into words, punctuation and whitespace runs', () => {
    expect(tokenizeForDiff('ab (1)  x')).toEqual(['ab', ' ', '(', '1', ')', '  ', 'x'])
  })
})

describe('parseDiff multi-file diffs', () => {
  const TWO_FILES = [
    'diff --git a/a.ts b/a.ts',
    'index 111..222 100644',
    '--- a/a.ts',
    '+++ b/a.ts',
    '@@ -1,2 +1,2 @@',
    '-const a = 1',
    '+const a = 2',
    ' same',
    'diff --git a/b.ts b/b.ts',
    'index 333..444 100644',
    '--- a/b.ts',
    '+++ b/b.ts',
    '@@ -1,2 +1,2 @@',
    ' same',
    '-const b = 1',
    '+const b = 2'
  ].join('\n')

  it('parses the second file header as meta, not as change lines', () => {
    const lines = parseDiff(TWO_FILES)
    const delTexts = lines.filter(l => l.kind === 'del').map(l => l.text)
    const addTexts = lines.filter(l => l.kind === 'add').map(l => l.text)
    expect(delTexts).toEqual(['const a = 1', 'const b = 1'])
    expect(addTexts).toEqual(['const a = 2', 'const b = 2'])
    expect(
      lines.filter(l => l.kind === 'meta' && l.text.startsWith('diff --git'))
    ).toHaveLength(2)
  })

  it('restarts line numbering for each file', () => {
    const lines = parseDiff(TWO_FILES)
    const dels = lines.filter(l => l.kind === 'del')
    expect(dels[0].oldNo).toBe(1)
    expect(dels[1].oldNo).toBe(2)
  })
})

describe('parseDiff hunk line numbers', () => {
  it('numbers each side from its own hunk start', () => {
    const lines = parseDiff(
      ['@@ -10,2 +40,2 @@', ' context', '-old', '+new'].join('\n')
    )
    const ctx = lines.find(l => l.kind === 'ctx')
    const del = lines.find(l => l.kind === 'del')
    const add = lines.find(l => l.kind === 'add')
    expect(ctx).toMatchObject({ oldNo: 10, newNo: 40 })
    expect(del?.oldNo).toBe(11)
    expect(add?.newNo).toBe(41)
  })

  it('numbers a new file from line 1', () => {
    const lines = parseDiff(['@@ -0,0 +1,2 @@', '+one', '+two'].join('\n'))
    expect(lines.filter(l => l.kind === 'add').map(l => l.newNo)).toEqual([1, 2])
  })
})

describe('parseDiff binary patches', () => {
  it('collapses a purely binary patch to warning and meta lines', () => {
    const lines = parseDiff(
      [
        'diff --git a/img.png b/img.png',
        'index 111..222 100644',
        'Binary files a/img.png and b/img.png differ'
      ].join('\n')
    )
    expect(lines.length).toBeGreaterThan(0)
    expect(lines.every(l => l.kind === 'meta' || l.kind === 'warning')).toBe(true)
    expect(lines.some(l => l.kind === 'warning')).toBe(true)
  })

  it('keeps textual changes in a patch that also holds a binary file', () => {
    const lines = parseDiff(
      [
        'diff --git a/a.ts b/a.ts',
        'index 111..222 100644',
        '--- a/a.ts',
        '+++ b/a.ts',
        '@@ -1 +1 @@',
        '-const a = 1',
        '+const a = 2',
        'diff --git a/img.png b/img.png',
        'index 333..444 100644',
        'Binary files a/img.png and b/img.png differ'
      ].join('\n')
    )
    expect(lines.filter(l => l.kind === 'add').map(l => l.text)).toEqual([
      'const a = 2'
    ])
    expect(lines.filter(l => l.kind === 'del').map(l => l.text)).toEqual([
      'const a = 1'
    ])
    expect(
      lines.some(
        l => l.kind === 'warning' && l.text.startsWith('Binary files')
      )
    ).toBe(true)
  })

  it('does not number a GIT binary patch as text', () => {
    const lines = parseDiff(
      ['diff --git a/a.bin b/a.bin', 'GIT binary patch', 'literal 4', 'abcd'].join('\n')
    )
    expect(lines.some(l => l.kind === 'ctx' || l.kind === 'add' || l.kind === 'del')).toBe(
      false
    )
    expect(lines.some(l => l.kind === 'warning' && l.text === 'GIT binary patch')).toBe(true)
  })
})
