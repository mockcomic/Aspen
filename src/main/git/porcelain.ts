
export interface PorcelainEntry {
  readonly path: string
  readonly oldPath?: string
  readonly indexCode: string
  readonly worktreeCode: string
  readonly untracked: boolean
  readonly unmerged?: boolean
}

export interface PorcelainHeader {
  branch: string
  oid: string
  upstream?: string
  ahead: number
  behind: number
  detached: boolean
}

export interface PorcelainStatus {
  readonly header: PorcelainHeader
  readonly entries: ReadonlyArray<PorcelainEntry>
}

export function parsePorcelainStatus(output: string): PorcelainStatus {
  const records = output.split('\0')
  const header: PorcelainHeader = {
    branch: '',
    oid: '',
    ahead: 0,
    behind: 0,
    detached: false
  }
  const entries: PorcelainEntry[] = []

  for (let i = 0; i < records.length; i++) {
    const record = records[i]
    if (record.length === 0) continue

    const marker = record[0]

    if (marker === '#') {
      parseHeaderLine(record, header)
      continue
    }

    if (marker === '?') {
      entries.push({
        path: record.slice(2),
        indexCode: '?',
        worktreeCode: '?',
        untracked: true
      })
      continue
    }

    if (marker === '1') {
      const parts = record.split(' ')
      entries.push({
        path: parts.slice(8).join(' '),
        indexCode: parts[1]?.[0] ?? '.',
        worktreeCode: parts[1]?.[1] ?? '.',
        untracked: false
      })
      continue
    }

    if (marker === '2') {
      const parts = record.split(' ')
      const next = i + 1 < records.length ? records[i + 1] : undefined
      const hasOrigPath = next !== undefined
      if (hasOrigPath) i++
      entries.push({
        path: parts.slice(9).join(' '),
        indexCode: parts[1]?.[0] ?? '.',
        worktreeCode: parts[1]?.[1] ?? '.',
        untracked: false,
        oldPath: hasOrigPath ? next : undefined
      })
      continue
    }

    if (marker === 'u') {
      const parts = record.split(' ')
      const xy = parts[1] ?? 'UU'
      entries.push({
        path: parts.slice(10).join(' '),
        indexCode: xy[0] ?? 'U',
        worktreeCode: xy[1] ?? 'U',
        untracked: false,
        unmerged: true
      })
      continue
    }

    if (marker === '4') {
      const parts = record.split(' ')
      entries.push({
        path: parts.slice(3).join(' '),
        indexCode: parts[1]?.[0] ?? '.',
        worktreeCode: parts[1]?.[1] ?? '.',
        untracked: false
      })
      continue
    }

  }

  return { header, entries }
}

function parseHeaderLine(record: string, header: PorcelainHeader): void {
  const line = record.slice(2)
  const space = line.indexOf(' ')
  if (space === -1) return
  const key = line.slice(0, space)
  const value = line.slice(space + 1)

  switch (key) {
    case 'branch.head':
      header.detached = value === '(detached)'
      header.branch = value
      break
    case 'branch.oid':
      header.oid = value === '(corrupted)' ? '' : value
      break
    case 'branch.upstream':
      header.upstream = value
      break
    case 'branch.ab': {
      const plus = value.match(/\+(\d+)/)
      const minus = value.match(/-(\d+)/)
      header.ahead = plus ? parseInt(plus[1], 10) : 0
      header.behind = minus ? parseInt(minus[1], 10) : 0
      break
    }
  }
}
