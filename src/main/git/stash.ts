import { existsSync } from 'fs'
import { rename, rm } from 'fs/promises'
import type { StashApplyResult } from '../../shared/stash'
import { capStashMessage, classifyStashApplyError } from '../../shared/stash'
import type { StashEntry } from '../../shared/models'
import { execGit, GitExecError } from './exec'
import { safeJoin } from './repo-path'
import { getStatus } from './status'

const FIELD_SEP = ''
const RECORD_SEP = ''

const STASH_FORMAT = ['%gd', '%s', '%cI', '%b'].join(FIELD_SEP) + RECORD_SEP

export async function listStashes(repoPath: string): Promise<StashEntry[]> {
  const result = await execGit(
    ['stash', 'list', `--format=${STASH_FORMAT}`],
    { cwd: repoPath, timeoutMs: 15_000 }
  )
  return parseStashList(result.stdout)
}

export function parseStashList(output: string): StashEntry[] {
  return output
    .split(RECORD_SEP)
    .map(r => r.replace(/^\n+/, ''))
    .filter(r => r.trim().length > 0)
    .map((record, index) => {
      const parts = record.split(FIELD_SEP)
      const label = parts[0] ?? ''
      const message = parts[1] ?? ''
      const date = parts[2] ?? ''
      const description = parts.slice(3).join(FIELD_SEP)
      const onMatch = /^(?:On|WIP on)\s+([^:]+):/i.exec(message)
      return {
        index,
        label: label.trim() || `stash@{${index}}`,
        message: message.trim(),
        description: description.trim(),
        date: date.trim(),
        branch: onMatch?.[1]?.trim() ?? ''
      }
    })
}

export function buildStashMessage(title: string, description = ''): string {
  const subject = title.trim()
  const body = description.trim()
  return body.length === 0 ? subject : `${subject}\n\n${body}`
}

export async function stashAll(
  repoPath: string,
  message?: string
): Promise<string> {
  const status = await getStatus(repoPath)
  if (status.files.length === 0) {
    throw new Error('There is nothing to stash.')
  }
  if (status.conflictCount > 0) {
    throw new Error(
      'Resolve or discard the conflicted files before stashing changes.'
    )
  }

  const trimmed = message?.trim()
  const label =
    trimmed !== undefined && trimmed.length > 0
      ? trimmed
      : `Aspen on ${status.branch || 'HEAD'}`

  const result = await execGit(
    ['stash', 'push', '--include-untracked', '-m', label],
    { cwd: repoPath, timeoutMs: 60_000 }
  )
  const out = (result.stderr + result.stdout).trim()
  if (/No local changes to save/i.test(out)) {
    throw new Error('There is nothing to stash.')
  }
  return label
}

function stashRef(index: number): string {
  return `stash@{${index}}`
}

async function runStashApply(
  repoPath: string,
  verb: 'apply' | 'pop',
  index: number,
  withIndex: boolean
): Promise<StashApplyResult> {
  const args: string[] = ['stash', verb]
  if (withIndex) args.push('--index')
  args.push(stashRef(index))
  try {
    await execGit(args, { cwd: repoPath, timeoutMs: 60_000 })
    return { applied: true }
  } catch (err) {
    if (!(err instanceof GitExecError)) throw err
    const failure = classifyStashApplyError(
      err.result.stderr,
      err.result.stdout
    )
    if (failure !== null) return { applied: false, failure }

    try {
      const status = await getStatus(repoPath)
      if (status.conflictCount > 0) {
        return {
          applied: false,
          failure: {
            kind: 'merge-conflict',
            paths: status.files
              .filter(f => f.kind === 'conflicted')
              .map(f => f.path),
            message: capStashMessage(err.result.stdout || err.result.stderr)
          }
        }
      }
    } catch {

    }
    throw err
  }
}

export async function applyStash(
  repoPath: string,
  index: number,
  opts?: { readonly withIndex?: boolean }
): Promise<StashApplyResult> {
  return runStashApply(repoPath, 'apply', index, opts?.withIndex !== false)
}

export async function popStash(
  repoPath: string,
  index: number,
  opts?: { readonly withIndex?: boolean }
): Promise<StashApplyResult> {
  return runStashApply(repoPath, 'pop', index, opts?.withIndex !== false)
}

const BACKUP_SUFFIX = '.stash-backup'

export async function stashSetAsideCollisions(
  repoPath: string,
  paths: ReadonlyArray<string>
): Promise<string[]> {
  const moved: string[] = []
  for (const rel of paths) {
    const target = safeJoin(repoPath, rel)
    if (!existsSync(target)) continue
    let suffix = BACKUP_SUFFIX
    let backup = `${target}${suffix}`
    for (let n = 2; existsSync(backup); n += 1) {
      suffix = `${BACKUP_SUFFIX}.${n}`
      backup = `${target}${suffix}`
    }
    try {
      await rename(target, backup)
    } catch (err) {
      // Roll back the renames already performed in this call so a retry
      // does not produce .stash-backup.2 copies of files whose originals
      // were already moved.
      for (const prev of moved) {
        const prevTarget = safeJoin(repoPath, prev.replace(/\.stash-backup(\.\d+)?$/, ''))
        const prevBackup = safeJoin(repoPath, prev)
        try { await rename(prevBackup, prevTarget) } catch { /* best-effort */ }
      }
      throw new Error(
        `Could not move ${rel} aside: ${
          err instanceof Error ? err.message : String(err)
        }`
      )
    }
    moved.push(`${rel}${suffix}`)
  }
  return moved
}

export async function stashDiscardCollisions(
  repoPath: string,
  paths: ReadonlyArray<string>
): Promise<void> {
  for (const rel of paths) {
    const target = safeJoin(repoPath, rel)
    if (!existsSync(target)) continue
    try {
      await rm(target, { recursive: true, force: true })
    } catch (err) {
      throw new Error(
        `Could not delete local ${rel}: ${
          err instanceof Error ? err.message : String(err)
        }`
      )
    }
  }
}

export async function dropStash(
  repoPath: string,
  index: number
): Promise<void> {
  await execGit(['stash', 'drop', stashRef(index)], {
    cwd: repoPath,
    timeoutMs: 30_000
  })
}

export async function getStashDiff(
  repoPath: string,
  index: number,
  signal?: AbortSignal
): Promise<string> {
  const OK = new Set([0, 1])
  let diff = ''
  try {
    const withUntracked = await execGit(
      ['stash', 'show', '-p', '--include-untracked', stashRef(index)],
      { cwd: repoPath, timeoutMs: 60_000, successExitCodes: OK, signal }
    )
    // Exit 1 with empty stdout means git rejected the ref or the stash is
    // genuinely empty — not a success. Surface the error instead of falling
    // through to the tracked-only fallback with a misleading message.
    if (
      withUntracked.exitCode === 1 &&
      withUntracked.stdout.trim().length === 0 &&
      withUntracked.stderr.trim().length > 0
    ) {
      throw new GitExecError(
        ['stash', 'show', '-p', '--include-untracked', stashRef(index)].join(' '),
        withUntracked
      )
    }
    diff = withUntracked.stdout
  } catch {
    const tracked = await execGit(
      ['stash', 'show', '-p', stashRef(index)],
      { cwd: repoPath, timeoutMs: 60_000, successExitCodes: OK, signal }
    )
    if (
      tracked.exitCode === 1 &&
      tracked.stdout.trim().length === 0 &&
      tracked.stderr.trim().length > 0
    ) {
      throw new GitExecError(
        ['stash', 'show', '-p', stashRef(index)].join(' '),
        tracked
      )
    }
    diff = tracked.stdout
  }
  if (diff.trim().length === 0) {
    throw new Error('This stash has no readable changes.')
  }
  return diff
}

export async function setStashMessage(
  repoPath: string,
  index: number,
  title: string,
  description = '',
  branch = ''
): Promise<void> {
  const subject = title.trim()
  if (subject.length === 0) {
    throw new Error('A stash message needs at least a subject line.')
  }
  const prefix = branch.trim().length > 0 ? `On ${branch.trim()}: ` : ''
  const message = buildStashMessage(prefix + subject, description)

  const sha = (
    await execGit(['rev-parse', stashRef(index)], {
      cwd: repoPath,
      timeoutMs: 15_000
    })
  ).stdout.trim()

  const meta = (
    await execGit(
      [
        'log',
        '-1',
        '--format=%an%x1f%ae%x1f%ai%x1f%cn%x1f%ce%x1f%ci%x1f%T%x1f%P',
        sha
      ],
      { cwd: repoPath, timeoutMs: 15_000 }
    )
  ).stdout.trim()
  const [
    authorName = '',
    authorEmail = '',
    authorDate = '',
    committerName = '',
    committerEmail = '',
    committerDate = '',
    tree = '',
    parentsLine = ''
  ] = meta.split(FIELD_SEP)
  if (tree.length === 0) {
    throw new Error(`stash@{${index}} does not name a readable commit.`)
  }

  const created = await execGit(
    [
      '-c',
      'commit.gpgsign=false',
      'commit-tree',
      tree,
      ...parentsLine
        .split(' ')
        .filter(p => p.length > 0)
        .flatMap(p => ['-p', p]),
      '-m',
      message
    ],
    {
      cwd: repoPath,
      timeoutMs: 30_000,
      env: {
        GIT_AUTHOR_NAME: authorName,
        GIT_AUTHOR_EMAIL: authorEmail,
        GIT_AUTHOR_DATE: authorDate,
        GIT_COMMITTER_NAME: committerName,
        GIT_COMMITTER_EMAIL: committerEmail,
        GIT_COMMITTER_DATE: committerDate
      }
    }
  )
  const newSha = created.stdout.trim()
  const listed = await execGit(['stash', 'list', '--format=%H'], {
    cwd: repoPath,
    timeoutMs: 15_000
  })
  const before = listed.stdout.split(/\r?\n/).filter(line => line.length > 0)
  if (before[index] === undefined) {
    throw new Error(`stash@{${index}} disappeared before its message could be saved.`)
  }
  const order = before.slice()
  order[index] = newSha
  await execGit(['update-ref', '-d', 'refs/stash'], {
    cwd: repoPath,
    timeoutMs: 15_000
  })
  try {
    for (let i = order.length - 1; i >= 0; i -= 1) {
      const entry = order[i]
      if (entry === undefined) continue
      await execGit(['stash', 'store', entry], {
        cwd: repoPath,
        timeoutMs: 30_000
      })
    }
  } catch (err) {
    await execGit(['update-ref', '-d', 'refs/stash'], {
      cwd: repoPath,
      timeoutMs: 15_000
    }).catch(() => undefined)
    for (let i = before.length - 1; i >= 0; i -= 1) {
      const entry = before[i]
      if (entry === undefined) continue
      await execGit(['stash', 'store', entry], {
        cwd: repoPath,
        timeoutMs: 30_000
      }).catch(() => undefined)
    }
    throw err
  }
}
