export type DiffLineKind =
  | 'meta'
  | 'hunk'
  | 'add'
  | 'del'
  | 'ctx'
  | 'warning'

export interface DiffSegment {
  readonly text: string
  readonly changed: boolean
}

export interface DiffLine {
  readonly kind: DiffLineKind
  readonly text: string
  readonly oldNo: number | null
  readonly newNo: number | null
  readonly segments?: ReadonlyArray<DiffSegment>
}

interface MutableDiffLine extends DiffLine {
  segments?: ReadonlyArray<DiffSegment>
}

export function parseDiff(text: string): DiffLine[] {
  const lines: MutableDiffLine[] = []
  let oldNo = 0
  let newNo = 0
  let binary = false

  let inHunk = false
  for (const raw of text.split('\n')) {
    if (raw.length === 0) {
      continue
    }

    if (raw.startsWith('diff --git')) {
      inHunk = false
      lines.push({ kind: 'meta', text: raw, oldNo: null, newNo: null })
      continue
    }

    if (raw.startsWith('@@')) {      const m =
        raw.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/) ??
        raw.match(/^@@@+ -\d+(?:,\d+)? -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@@+/)
      if (m !== null) {
        oldNo = 0
        newNo = parseInt(m[1] ?? m[2], 10) - 1
        if (m[1] === undefined) {
          const mm = raw.match(/^-\d+/)
          oldNo = mm ? parseInt(mm[0].slice(1), 10) - 1 : 0
        }
      } else {
        oldNo = 0
        newNo = 0
      }
      inHunk = true
      lines.push({ kind: 'hunk', text: raw, oldNo: null, newNo: null })
      continue
    }

    if (
      !inHunk &&
      (raw.startsWith('index ') ||
        raw.startsWith('--- ') ||
        raw.startsWith('+++ ') ||
        raw.startsWith('new file') ||
        raw.startsWith('deleted file') ||
        raw.startsWith('similarity ') ||
        raw.startsWith('rename ') ||
        raw.startsWith('copy ') ||
        raw.startsWith('mode '))
    ) {
      lines.push({ kind: 'meta', text: raw, oldNo: null, newNo: null })
      continue
    }

    if (raw.startsWith('Binary files')) {
      binary = true
      lines.push({ kind: 'warning', text: raw, oldNo: null, newNo: null })
      continue
    }

    if (raw.startsWith('\\')) {
      lines.push({ kind: 'warning', text: raw, oldNo: null, newNo: null })
      continue
    }

    if (raw.startsWith('+')) {
      newNo += 1
      lines.push({ kind: 'add', text: raw.slice(1), oldNo: null, newNo })
    } else if (raw.startsWith('-')) {
      oldNo += 1
      lines.push({ kind: 'del', text: raw.slice(1), oldNo, newNo: null })
    } else {
      oldNo += 1
      newNo += 1
      lines.push({
        kind: 'ctx',
        text: raw.startsWith(' ') ? raw.slice(1) : raw,
        oldNo,
        newNo
      })
    }
  }

  // A patch that mixes a binary file with textual changes keeps its text —
  // only a purely binary patch collapses to the warning + meta lines.
  if (
    binary &&
    !lines.some(l => l.kind === 'add' || l.kind === 'del' || l.kind === 'ctx')
  ) {
    return lines.filter(l => l.kind === 'warning' || l.kind === 'meta')
  }

  annotateWordDiff(lines)
  return lines
}

export function annotateWordDiff(lines: MutableDiffLine[]): void {
  let i = 0
  while (i < lines.length) {
    if (lines[i].kind !== 'del') {
      i++
      continue
    }
    let delEnd = i
    while (delEnd < lines.length && lines[delEnd].kind === 'del') delEnd++
    let addEnd = delEnd
    while (addEnd < lines.length && lines[addEnd].kind === 'add') addEnd++

    const dels = lines.slice(i, delEnd)
    const adds = lines.slice(delEnd, addEnd)
    for (const pair of alignRuns(dels, adds)) {
      const left = pair.del
      const right = pair.add
      if (left === undefined || right === undefined) continue
      if (left.text === right.text) continue
      if (
        left.text.length > MAX_WORD_DIFF_CHARS ||
        right.text.length > MAX_WORD_DIFF_CHARS
      ) {
        continue
      }
      const parts = charDiff(left.text, right.text)
      left.segments = parts
        .filter(part => !part.inserted)
        .map(part => ({ text: part.text, changed: part.changed }))
      right.segments = parts
        .filter(part => !part.deleted)
        .map(part => ({ text: part.text, changed: part.changed }))
    }
    i = addEnd > i ? addEnd : i + 1
  }
}

const MAX_WORD_DIFF_CHARS = 2000

export interface AlignedPair<Line> {
  readonly del?: Line
  readonly add?: Line
}

const MAX_ALIGN_CELLS = 250_000

function positionalPairs<Line>(
  dels: ReadonlyArray<Line>,
  adds: ReadonlyArray<Line>
): AlignedPair<Line>[] {
  const rows: AlignedPair<Line>[] = []
  const pairs = Math.min(dels.length, adds.length)
  for (let p = 0; p < pairs; p++) rows.push({ del: dels[p], add: adds[p] })
  for (let p = pairs; p < dels.length; p++) rows.push({ del: dels[p] })
  for (let p = pairs; p < adds.length; p++) rows.push({ add: adds[p] })
  return rows
}

export function alignRuns<Line extends { readonly text: string }>(
  dels: ReadonlyArray<Line>,
  adds: ReadonlyArray<Line>
): ReadonlyArray<AlignedPair<Line>> {
  const n = dels.length
  const m = adds.length
  if (n === 0 || m === 0 || n * m > MAX_ALIGN_CELLS) {
    return positionalPairs(dels, adds)
  }

  const table = new Uint32Array((n + 1) * (m + 1))
  const width = m + 1
  const at = (i: number, j: number): number => table[i * width + j]
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i * width + j] =
        dels[i].text === adds[j].text
          ? at(i + 1, j + 1) + 1
          : Math.max(at(i + 1, j), at(i, j + 1))
    }
  }

  const rows: AlignedPair<Line>[] = []
  let pendingDels: Line[] = []
  let pendingAdds: Line[] = []
  const flush = (): void => {
    if (pendingDels.length === 0 && pendingAdds.length === 0) return
    rows.push(...positionalPairs(pendingDels, pendingAdds))
    pendingDels = []
    pendingAdds = []
  }

  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (dels[i].text === adds[j].text) {
      flush()
      rows.push({ del: dels[i], add: adds[j] })
      i++
      j++
    } else if (at(i + 1, j) >= at(i, j + 1)) {
      pendingDels.push(dels[i])
      i++
    } else {
      pendingAdds.push(adds[j])
      j++
    }
  }
  while (i < n) {
    pendingDels.push(dels[i])
    i++
  }
  while (j < m) {
    pendingAdds.push(adds[j])
    j++
  }
  flush()
  return rows
}

export interface SplitRow {
  readonly hunk?: string
  readonly left?: DiffLine
  readonly right?: DiffLine
}

export function buildSplitRows(lines: ReadonlyArray<DiffLine>): SplitRow[] {
  const rows: SplitRow[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (line.kind === 'hunk') {
      rows.push({ hunk: line.text })
      i++
      continue
    }
    if (line.kind === 'meta' || line.kind === 'warning') {
      rows.push({ hunk: line.text })
      i++
      continue
    }
    if (line.kind === 'ctx') {
      rows.push({ left: line, right: line })
      i++
      continue
    }
    let delEnd = i
    while (delEnd < lines.length && lines[delEnd].kind === 'del') delEnd++
    let addEnd = delEnd
    while (addEnd < lines.length && lines[addEnd].kind === 'add') addEnd++
    for (const pair of alignRuns(
      lines.slice(i, delEnd),
      lines.slice(delEnd, addEnd)
    )) {
      rows.push({ left: pair.del, right: pair.add })
    }
    i = addEnd > i ? addEnd : i + 1
  }
  return rows
}

interface CharPart {
  readonly text: string
  readonly changed: boolean
  readonly deleted: boolean
  readonly inserted: boolean
}

export function tokenizeForDiff(text: string): string[] {
  return text.match(/\s+|\w+|[^\s\w]/g) ?? []
}

export function charDiff(a: string, b: string): CharPart[] {
  const left = tokenizeForDiff(a)
  const right = tokenizeForDiff(b)
  const n = left.length
  const m = right.length

  const table: number[][] = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(0)
  )
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i][j] =
        left[i] === right[j]
          ? table[i + 1][j + 1] + 1
          : Math.max(table[i + 1][j], table[i][j + 1])
    }
  }

  const parts: CharPart[] = []
  const push = (
    text: string,
    changed: boolean,
    deleted: boolean,
    inserted: boolean
  ): void => {
    const last = parts[parts.length - 1]
    if (
      last !== undefined &&
      last.changed === changed &&
      last.deleted === deleted &&
      last.inserted === inserted
    ) {
      parts[parts.length - 1] = { text: last.text + text, changed, deleted, inserted }
    } else {
      parts.push({ text, changed, deleted, inserted })
    }
  }

  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (left[i] === right[j]) {
      push(left[i], false, false, false)
      i++
      j++
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      push(left[i], true, true, false)
      i++
    } else {
      push(right[j], true, false, true)
      j++
    }
  }
  while (i < n) {
    push(left[i], true, true, false)
    i++
  }
  while (j < m) {
    push(right[j], true, false, true)
    j++
  }
  return parts
}

export function isBinaryDiff(text: string): boolean {
  return text.includes('Binary files') || text.includes('GIT binary patch')
}

// ---------------------------------------------------------------------------
// Find in diff (pure display helpers — unit-tested)
// ---------------------------------------------------------------------------

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Wraps every case-insensitive occurrence of `query` in <mark> tags,
 * skipping HTML tags so the syntax-highlight markup stays intact. Used by
 * the diff view's find bar.
 */
export function markMatchesInHtml(html: string, query: string): string {
  const needle = query.trim()
  if (needle.length === 0) return html
  const re = new RegExp(escapeRegExp(needle), 'gi')
  return html
    .split(/(<[^>]*>)/g)
    .map(part =>
      part.startsWith('<') ? part : part.replace(re, m => `<mark>${m}</mark>`)
    )
    .join('')
}

/** Counts non-overlapping case-insensitive occurrences in one line. */
export function countLineMatches(text: string, query: string): number {
  const needle = query.trim().toLowerCase()
  if (needle.length === 0) return 0
  const lowered = text.toLowerCase()
  let count = 0
  let idx = lowered.indexOf(needle)
  while (idx !== -1) {
    count++
    idx = lowered.indexOf(needle, idx + needle.length)
  }
  return count
}
