
export interface SubmoduleEntry {
  readonly path: string
  readonly sha: string
  readonly flag: 'ok' | 'uninitialized' | 'updated' | 'conflicted'

  readonly describe: string | null
}

const LINE_RE = /^([-+U ])([0-9a-f]{7,64})\s+(.+)$/

function flagOf(char: string): SubmoduleEntry['flag'] {
  if (char === '-') return 'uninitialized'
  if (char === '+') return 'updated'
  if (char === 'U') return 'conflicted'
  return 'ok'
}

export function parseSubmoduleStatus(stdout: string): SubmoduleEntry[] {
  const entries: SubmoduleEntry[] = []
  for (const line of stdout.split(/\r?\n/)) {
    const match = line.match(LINE_RE)
    if (match === null) continue
    const flagChar = match[1]
    const sha = match[2]
    let path = match[3]
    if (
      flagChar === undefined ||
      sha === undefined ||
      path === undefined
    ) {
      continue
    }
    let describe: string | null = null
    const described = /^(.*\S)\s+\(([^)]*)\)$/.exec(path)
    if (described !== null) {
      path = described[1] ?? path
      const text = described[2] ?? ''
      describe = text.length > 0 ? text : null
    }
    entries.push({
      path,
      sha,
      flag: flagOf(flagChar),
      describe
    })
  }
  return entries
}