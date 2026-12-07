import { rmSync } from 'fs'
import { writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { getLog } from './log'
import { getStatus } from './status'
import { execGit, GitExecError } from './exec'

export interface TodoCommit {
  readonly sha: string
  readonly summary: string
}

/**
 * Builds the `git rebase -i` todo list that moves `toMoveShas` right before
 * `beforeCommitSha` (or to the end of the history when null).
 *
 * `commitsNewestFirst` is the log range the rebase will replay, oldest entry
 * last — the same shape GitHub Desktop's reorder.ts consumes. The algorithm
 * mirrors it: commits to move are held until the anchor commit is seen (so
 * their relative order survives), then replayed at the anchor; anything after
 * the anchor is replayed last.
 */
export function buildReorderTodo(
  commitsNewestFirst: ReadonlyArray<TodoCommit>,
  toMoveShas: ReadonlySet<string>,
  beforeCommitSha: string | null
): string[] {
  const lines: string[] = []
  let foundBase = false
  const heldBeforeBase: TodoCommit[] = []
  const afterReorder: TodoCommit[] = []

  // Traversed oldest → newest, like the replay order git will use.
  for (let i = commitsNewestFirst.length - 1; i >= 0; i--) {
    const commit = commitsNewestFirst[i]
    if (toMoveShas.has(commit.sha)) {
      if (foundBase) {
        lines.push(`pick ${commit.sha} ${commit.summary}`)
      } else {
        heldBeforeBase.push(commit)
      }
      continue
    }
    if (beforeCommitSha !== null && commit.sha === beforeCommitSha) {
      foundBase = true
      afterReorder.push(commit)
      for (const held of heldBeforeBase) {
        lines.push(`pick ${held.sha} ${held.summary}`)
      }
      continue
    }
    if (foundBase) {
      afterReorder.push(commit)
      continue
    }
    lines.push(`pick ${commit.sha} ${commit.summary}`)
  }

  for (const commit of afterReorder) {
    lines.push(`pick ${commit.sha} ${commit.summary}`)
  }

  if (beforeCommitSha === null) {
    for (const held of heldBeforeBase) {
      lines.push(`pick ${held.sha} ${held.summary}`)
    }
  } else if (!foundBase) {
    throw new Error(
      'The commit to move before was not found in the history — the move would drop the selected commits.'
    )
  }

  return lines
}

/**
 * Builds the todo list that squashes `toSquashShas` onto `squashOntoSha`:
 * the onto commit is picked, every other selected commit squashes into it,
 * and the rest of the range replays unchanged. Mirrors GitHub Desktop's
 * squash.ts ordering rules.
 */
export function buildSquashTodo(
  commitsNewestFirst: ReadonlyArray<TodoCommit>,
  toSquashShas: ReadonlySet<string>,
  squashOntoSha: string
): string[] {
  if (toSquashShas.has(squashOntoSha)) {
    throw new Error(
      'The commits to squash cannot contain the commit to squash onto.'
    )
  }
  const lines: string[] = []
  let foundOnto = false
  const heldAtSquash: TodoCommit[] = []
  const afterSquash: TodoCommit[] = []

  for (let i = commitsNewestFirst.length - 1; i >= 0; i--) {
    const commit = commitsNewestFirst[i]
    if (toSquashShas.has(commit.sha)) {
      if (foundOnto) {
        lines.push(`squash ${commit.sha} ${commit.summary}`)
      } else {
        heldAtSquash.push(commit)
      }
      continue
    }
    if (commit.sha === squashOntoSha) {
      foundOnto = true
      heldAtSquash.push(commit)
      heldAtSquash.forEach((held, j) => {
        lines.push(`${j === 0 ? 'pick' : 'squash'} ${held.sha} ${held.summary}`)
      })
      heldAtSquash.length = 0
      continue
    }
    if (foundOnto) {
      afterSquash.push(commit)
      continue
    }
    lines.push(`pick ${commit.sha} ${commit.summary}`)
  }

  for (const commit of afterSquash) {
    lines.push(`pick ${commit.sha} ${commit.summary}`)
  }

  if (!foundOnto) {
    throw new Error(
      'The commit to squash onto was not found in the history — the squash would drop the selected commits.'
    )
  }

  return lines
}

interface RangeResult {
  /** Log range (newest first) from the anchor commit to HEAD. */
  commits: ReadonlyArray<TodoCommit>
  /** Commit just before the oldest changed commit, or null at the root. */
  lastRetained: string | null
}

/**
 * Loads the replay range for an interactive rebase over `anchors` (the
 * commits that will be moved or squashed) plus optional `extra` (the anchor
 * commit the move/squash targets). The range starts just before the oldest
 * affected commit so the rebase never drops anything.
 */
async function loadRange(
  repoPath: string,
  anchors: ReadonlySet<string>,
  extra: string | null
): Promise<RangeResult> {
  const log = await getLog(repoPath, { maxCount: 500 })
  const known = new Set(log.map(c => c.sha))
  for (const sha of anchors) {
    if (!known.has(sha)) {
      throw new Error(`"${sha.slice(0, 10)}" is not in the history of this branch.`)
    }
  }
  if (extra !== null && !known.has(extra)) {
    throw new Error(
      `"${extra.slice(0, 10)}" is not in the history of this branch.`
    )
  }

  const relevant = log.filter(
    c => anchors.has(c.sha) || (extra !== null && c.sha === extra)
  )
  // log is newest-first and `relevant` preserves that order, so its last
  // entry is the oldest affected commit — the range starts just before it.
  const oldest = relevant[relevant.length - 1]
  const oldestIndexInLog = log.indexOf(oldest)
  const lastRetained =
    oldestIndexInLog + 1 < log.length ? log[oldestIndexInLog + 1].sha : null

  const commits: TodoCommit[] = lastRetained === null
    ? log.map(c => ({ sha: c.sha, summary: c.summary }))
    : log
        .slice(oldestIndexInLog)
        .map(c => ({ sha: c.sha, summary: c.summary }))

  return { commits, lastRetained }
}

async function guardInteractive(repoPath: string, verb: string): Promise<void> {
  const status = await getStatus(repoPath)
  if (status.detached || status.branch.length === 0) {
    throw new Error(
      `Cannot ${verb} while on a detached HEAD — check out a branch first.`
    )
  }
  const { merge, rebase, cherryPick, revert } = status.inProgress
  if (merge || rebase || cherryPick || revert) {
    throw new Error(
      `Finish or abort the current merge/rebase/cherry-pick/revert before ${verb}.`
    )
  }
  if (status.files.length > 0) {
    throw new Error(
      `Commit or stash your local changes before ${verb}.`
    )
  }
}

let tempCounter = 0

function tempFile(prefix: string): string {
  tempCounter += 1
  return join(
    tmpdir(),
    `aspen-${prefix}-${process.pid}-${Date.now()}-${tempCounter}.txt`
  )
}

/**
 * Runs `git rebase -i` with a pre-built todo list, the same mechanism GitHub
 * Desktop uses: `-c sequence.editor=cat "<todo>" >` plus a `GIT_EDITOR` that
 * cats the squashed commit's message (or `:` to accept the default).
 */
async function runInteractiveRebase(
  repoPath: string,
  todoLines: ReadonlyArray<string>,
  lastRetained: string | null,
  commitMessage: string | null
): Promise<string> {
  const shellPath = (p: string) => p.replace(/\\/g, '/')
  const todoPath = tempFile('todo')
  await writeFile(todoPath, `${todoLines.join('\n')}\n`, 'utf8')
  let messagePath: string | null = null
  try {
    const env: Record<string, string> = { GIT_EDITOR: ':' }
    if (commitMessage !== null && commitMessage.trim().length > 0) {
      messagePath = tempFile('msg')
      await writeFile(messagePath, commitMessage, 'utf8')
      env.GIT_EDITOR = `cat "${shellPath(messagePath)}" >`
    }
    const args = [
      '-c',
      `sequence.editor=cat "${shellPath(todoPath)}" >`,
      'rebase',
      '-i',
      lastRetained ?? '--root'
    ]
    try {
      const r = await execGit(args, {
        cwd: repoPath,
        timeoutMs: 300_000,
        env
      })
      return (r.stdout + r.stderr).trim()
    } catch (err) {
      if (err instanceof GitExecError && err.result.exitCode === 1) {
        const after = await getStatus(repoPath)
        if (after.inProgress.rebase) {
          throw new Error(
            `Rebase conflict — the history rewrite needs attention:\n` +
              (err.result.stdout + err.result.stderr).trim()
          )
        }
      }
      throw err
    }
  } finally {
    rmSync(todoPath, { force: true })
    if (messagePath !== null) rmSync(messagePath, { force: true })
  }
}

/**
 * "Reorder commit(s)…" — moves the selected commits right before
 * `beforeCommitSha` (or to the end of the history when null) via an
 * interactive rebase. Conflicts pause the rebase: the existing Continue/Abort
 * workflow finishes it.
 */
export async function reorderCommits(
  repoPath: string,
  toMoveShas: ReadonlyArray<string>,
  beforeCommitSha: string | null
): Promise<string> {
  if (toMoveShas.length === 0) {
    throw new Error('Pick at least one commit to move.')
  }
  await guardInteractive(repoPath, 'reorder commits')
  const anchors = new Set(toMoveShas)
  const { commits, lastRetained } = await loadRange(
    repoPath,
    anchors,
    beforeCommitSha
  )
  const todo = buildReorderTodo(commits, anchors, beforeCommitSha)
  const output = await runInteractiveRebase(
    repoPath,
    todo,
    lastRetained,
    null
  )
  return output.length > 0 ? output : 'History reordered.'
}

/**
 * "Squash selected commits…" — folds `toSquashShas` into `squashOntoSha`
 * (which keeps its place in the history) with `commitMessage` as the new
 * message.
 */
export async function squashCommits(
  repoPath: string,
  toSquashShas: ReadonlyArray<string>,
  squashOntoSha: string,
  commitMessage: string
): Promise<string> {
  if (toSquashShas.length === 0) {
    throw new Error('Pick at least one commit to squash.')
  }
  await guardInteractive(repoPath, 'squash commits')
  const anchors = new Set(toSquashShas)
  const { commits, lastRetained } = await loadRange(
    repoPath,
    anchors,
    squashOntoSha
  )
  const todo = buildSquashTodo(commits, anchors, squashOntoSha)
  const output = await runInteractiveRebase(
    repoPath,
    todo,
    lastRetained,
    commitMessage
  )
  return output.length > 0 ? output : 'Commits squashed.'
}