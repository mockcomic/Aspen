import { describe, expect, it } from 'vitest'
import {
  buildSelectionPatch,
  effectiveNewNumbers,
  type DiffLineLike
} from '../src/shared/diff-selection'

const HEADER: DiffLineLike[] = [
  { kind: 'meta', text: 'diff --git a/src/app.ts b/src/app.ts', oldNo: null, newNo: null },
  { kind: 'meta', text: 'index 1234567..89abcde 100644', oldNo: null, newNo: null },
  { kind: 'meta', text: '--- a/src/app.ts', oldNo: null, newNo: null },
  { kind: 'meta', text: '+++ b/src/app.ts', oldNo: null, newNo: null },
  { kind: 'hunk', text: '@@ -10,4 +10,5 @@', oldNo: null, newNo: null },
  { kind: 'ctx', text: 'const kept = true;', oldNo: 10, newNo: 10 },
  { kind: 'add', text: 'const added = 1;', oldNo: null, newNo: 11 },
  { kind: 'del', text: 'const gone = 0;', oldNo: 11, newNo: null },
  { kind: 'add', text: 'const added2 = 2;', oldNo: null, newNo: 12 },
  { kind: 'ctx', text: 'const tail = 1;', oldNo: 12, newNo: 13 }
]

describe('effectiveNewNumbers', () => {
  it('maps add/ctx to new positions and del to their slot', () => {
    expect(effectiveNewNumbers(HEADER)).toEqual([
      null,
      null,
      null,
      null,
      null,
      10,
      11,
      -1,
      12,
      13
    ])
  })
})

describe('buildSelectionPatch', () => {
  it('keeps only selected changes plus context, with recomputed counts', () => {
    const patch = buildSelectionPatch(HEADER, new Set([11]))
    expect(patch).not.toBeNull()
    const lines = (patch ?? '').split('\n')
    expect(lines[0]).toBe('diff --git a/src/app.ts b/src/app.ts')
    expect(lines).toContain('@@ -10,3 +10,4 @@')
    expect(lines).toContain('+const added = 1;')
    expect(lines).toContain(' const gone = 0;')
    expect(lines).not.toContain('-const gone = 0;')
    expect(lines).toContain(' const kept = true;')
    expect(lines).toContain(' const tail = 1;')

    expect(lines).not.toContain('+const added2 = 2;')
  })

  it('drops hunks whose changes are all unselected', () => {
    const patch = buildSelectionPatch(HEADER, new Set([13]))

    expect(patch).toBeNull()
  })

  it('returns null for an empty selection', () => {
    expect(buildSelectionPatch(HEADER, new Set())).toBeNull()
  })

  it('selects a deletion on its own and keeps it out of the addition', () => {
    const patch = buildSelectionPatch(HEADER, new Set([-1]))
    expect(patch).toContain('-const gone = 0;')
    expect(patch).not.toContain('+const added = 1;')
  })

  it('gives consecutive deletions distinct ids and keeps an unselected one as context', () => {
    const lines: DiffLineLike[] = [
      { kind: 'hunk', text: '@@ -10,3 +10,1 @@', oldNo: null, newNo: null },
      { kind: 'del', text: 'gone1', oldNo: 10, newNo: null },
      { kind: 'del', text: 'gone2', oldNo: 11, newNo: null },
      { kind: 'ctx', text: 'kept', oldNo: 12, newNo: 10 }
    ]
    expect(effectiveNewNumbers(lines)).toEqual([null, -1, -2, 10])
    const patch = buildSelectionPatch(lines, new Set([-2]))
    expect(patch).toContain(' gone1')
    expect(patch).toContain('-gone2')
    expect(patch).toContain('@@ -10,3 +10,2 @@')
  })

  it('joins multiple hunks', () => {
    const twoHunks: DiffLineLike[] = [
      ...HEADER,
      { kind: 'hunk', text: '@@ -50,2 +51,3 @@', oldNo: null, newNo: null },
      { kind: 'ctx', text: 'far = 1;', oldNo: 50, newNo: 51 },
      { kind: 'add', text: 'far2 = 2;', oldNo: null, newNo: 52 },
      { kind: 'ctx', text: 'end = 3;', oldNo: 51, newNo: 53 }
    ]
    const patch = buildSelectionPatch(twoHunks, new Set([11, 52]))
    expect(patch).not.toBeNull()
    expect(patch).toContain('@@ -10,3 +10,4 @@')
    expect(patch).toContain('@@ -50,2 +51,3 @@')
    expect(patch).toContain('+far2 = 2;')
  })
})