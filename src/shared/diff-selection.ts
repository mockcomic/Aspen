/**
 * Line-level diff selection (GD's models/diff/diff-selection.ts + the
 * assisted-commit selection flow): which changed lines a partial commit
 * should contain, and the patch that stages exactly them.
 */

export interface DiffLineLike {
  readonly kind: string
  readonly text: string
  readonly oldNo: number | null
  readonly newNo: number | null
}

/**
 * Effective new-file line number per line (parallel array; null for
 * meta/hunk/warning lines). Added and context lines carry their own newNo;
 * deleted lines sit at the new-file position they would occupy.
 */
export function effectiveNewNumbers(
  lines: ReadonlyArray<DiffLineLike>
): Array<number | null> {
  const out: Array<number | null> = []
  let newCounter = 0
  for (const line of lines) {
    if (line.kind === 'hunk') {
      const m = line.text.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/)
      newCounter = m !== null ? Number.parseInt(m[2] ?? '0', 10) - 1 : 0
      out.push(null)
    } else if (line.kind === 'add') {
      newCounter += 1
      out.push(newCounter)
    } else if (line.kind === 'del') {
      out.push(newCounter)
    } else if (line.kind === 'ctx') {
      newCounter += 1
      out.push(newCounter)
    } else {
      out.push(null)
    }
  }
  return out
}

interface KeptLine {
  readonly sign: '+' | '-' | ' '
  readonly text: string
}

interface KeptHunk {
  readonly header: string
  readonly oldStart: number
  readonly newStart: number
  readonly kept: KeptLine[]
}

/**
 * Rebuild a unified patch containing only the selected lines (context lines
 * ride along so `git apply` has anchors). Returns null when the selection
 * stages nothing. `git apply --recount` fixes any count drift.
 */
export function buildSelectionPatch(
  lines: ReadonlyArray<DiffLineLike>,
  selected: ReadonlySet<number>
): string | null {
  const eff = effectiveNewNumbers(lines)
  const header: string[] = []
  const hunks: KeptHunk[] = []
  let current: KeptHunk | null = null

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] as DiffLineLike
    if (line.kind === 'meta') {
      header.push(line.text)
      continue
    }
    if (line.kind === 'hunk') {
      const m = line.text.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/)
      current = {
        header: line.text,
        oldStart: m !== null ? Number.parseInt(m[1] ?? '0', 10) : 0,
        newStart: m !== null ? Number.parseInt(m[2] ?? '0', 10) : 0,
        kept: []
      }
      hunks.push(current)
      continue
    }
    if (line.kind === 'add' || line.kind === 'del' || line.kind === 'ctx') {
      if (current === null) continue
      const effNo = eff[i]
      const keep =
        line.kind === 'ctx' || (effNo !== null && selected.has(effNo))
      if (keep) {
        current.kept.push({
          sign: line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' ',
          text: line.text
        })
      }
      continue
    }
    // warning lines (binary markers, "\ No newline") never stage.
  }

  const out: string[] = [...header]
  for (const hunk of hunks) {
    const changes = hunk.kept.filter(k => k.sign !== ' ')
    if (changes.length === 0) continue
    const oldCount = hunk.kept.filter(k => k.sign !== '+').length
    const newCount = hunk.kept.filter(k => k.sign !== '-').length
    out.push(`@@ -${hunk.oldStart},${oldCount} +${hunk.newStart},${newCount} @@`)
    for (const k of hunk.kept) out.push(`${k.sign}${k.text}`)
  }
  if (out.length === header.length) return null
  return `${out.join('\n')}\n`
}