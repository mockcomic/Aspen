import type { CommitInfo, LogQuery } from '../../shared/models'
import { execGit } from './exec'

const FIELD_SEP = ''
const RECORD_SEP = ''

const DEFAULT_MAX_COUNT = 300

const UNPUSHED_SET_CAP = 5000

export async function getLog(
  repoPath: string,
  query: LogQuery = {}
): Promise<CommitInfo[]> {
  const mode = query.unpushed ?? 'off'
  const range = mode === 'off' ? [] : await unpushedRange(repoPath)
  let outgoing: ReadonlySet<string> | null = null
  if (mode === 'mark') {
    const set = await outgoingShas(repoPath, range)
    if (set.complete) outgoing = set.shas
  }

  const result = await execGit(
    buildLogArgs(query, mode === 'only' ? range : []),
    {
      cwd: repoPath,
      timeoutMs: 30_000
    }
  )

  const commits = parseLogOutput(result.stdout)
  if (mode === 'off') return commits
  return commits.map(c => ({
    ...c,
    unpushed: mode === 'only' || (outgoing !== null && outgoing.has(c.sha))
  }))
}

/**
 * Log for an arbitrary revision range (e.g. `origin/main..HEAD`), used by the
 * compare-to-branch view. Same fields and parsing as getLog.
 */
export async function getLogInRange(
  repoPath: string,
  range: ReadonlyArray<string>,
  maxCount = 100
): Promise<CommitInfo[]> {
  const result = await execGit(buildLogArgs({ maxCount }, range), {
    cwd: repoPath,
    timeoutMs: 30_000
  })
  return parseLogOutput(result.stdout)
}

function parseLogOutput(stdout: string): CommitInfo[] {
  return stdout
    .split(RECORD_SEP)
    .map(r => r.replace(/^\n+/, ''))
    .filter(r => r.trim().length > 0)
    .map(record => {
      const fields = record.split(FIELD_SEP)
      const [sha, parents, authorName, authorEmail, date, summary, decorations] =
        fields
      const body = fields.slice(7).join(FIELD_SEP)
      const parentList = (parents ?? '').split(' ').filter(p => p.length > 0)
      const rawBody = (body ?? '').replace(/^\r?\n+/, '')
      const firstNewline = rawBody.indexOf('\n')
      const withoutSubject =
        firstNewline === -1 ? '' : rawBody.slice(firstNewline + 1)
      return {
        sha,
        parents: parentList,
        authorName: authorName ?? '',
        authorEmail: authorEmail ?? '',
        date: date ?? '',
        summary: summary ?? '',
        body: withoutSubject.trim(),
        isMerge: parentList.length > 1,
        unpushed: false,
        tags: parseDecoratedTags(decorations ?? '')
      }
    })
}

/**
 * Pulls the tag names out of a `git log --format=%D` decoration list, e.g.
 * "HEAD -> main, origin/main, tag: v1.0, tag: v1.1" → ["v1.0", "v1.1"].
 */
export function parseDecoratedTags(decorations: string): string[] {
  const tags: string[] = []
  for (const entry of decorations.split(',')) {
    const trimmed = entry.trim()
    if (trimmed.startsWith('tag: ')) {
      const name = trimmed.slice('tag: '.length).trim()
      if (name.length > 0) tags.push(name)
    }
  }
  return tags
}

export function buildLogArgs(
  query: LogQuery = {},
  range: ReadonlyArray<string> = []
): string[] {
  const maxCount = positiveInt(query.maxCount) ?? DEFAULT_MAX_COUNT
  const skip = positiveInt(query.skip) ?? 0

  const args = [
    'log',
    `--max-count=${maxCount}`,
    `--skip=${skip}`,
    `--format=${['%H', '%P', '%an', '%ae', '%aI', '%s', '%D', '%B'].join(FIELD_SEP)}${RECORD_SEP}`
  ]

  const search = query.search?.trim()
  if (search !== undefined && search.length > 0) {
    args.push('-i', `--grep=${search}`)
  }
  const author = query.author?.trim()
  if (author !== undefined && author.length > 0) {
    args.push(`--author=${author}`)
  }
  args.push(...range)
  return args
}

export async function unpushedRange(
  repoPath: string
): Promise<ReadonlyArray<string>> {
  const live = await execGit(
    ['rev-parse', '--verify', '--quiet', '--end-of-options', '@{upstream}'],
    {
      cwd: repoPath,
      successExitCodes: new Set([0, 1, 128]),
      timeoutMs: 10_000
    }
  )
  return live.exitCode === 0 && live.stdout.trim().length > 0
    ? ['@{upstream}..HEAD']
    : ['HEAD', '--not', '--remotes']
}

async function outgoingShas(
  repoPath: string,
  range: ReadonlyArray<string>
): Promise<{ shas: ReadonlySet<string>; complete: boolean }> {
  const result = await execGit(
    ['rev-list', `--max-count=${UNPUSHED_SET_CAP}`, ...range],
    {
      cwd: repoPath,
      successExitCodes: new Set([0, 1, 128]),
      timeoutMs: 30_000
    }
  )
  if (result.exitCode !== 0) return { shas: new Set<string>(), complete: false }
  const shas = result.stdout.split(/\r?\n/).filter(line => line.length > 0)
  return { shas: new Set(shas), complete: shas.length < UNPUSHED_SET_CAP }
}

function positiveInt(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined
  const int = Math.floor(value)
  return int > 0 ? int : undefined
}
