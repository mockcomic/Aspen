import { readFile } from 'fs/promises'
import type { DiffCheck } from '../../shared/models'
import { execGit, GitExecError } from './exec'
import { safeJoin } from './repo-path'

export async function getPathDiff(
  repoPath: string,
  path: string,
  oldPath?: string,
  hideWhitespace = false
): Promise<string> {
  const args = ['diff', '--no-ext-diff']
  if (hideWhitespace) args.push('-w')
  args.push('HEAD', '-U3', '--')
  if (oldPath !== undefined) args.push(oldPath)
  args.push(path)

  let stdout = ''
  try {
    stdout = (
      await execGit(args, {
        cwd: repoPath,
        timeoutMs: 30_000,
        successExitCodes: new Set([0, 1])
      })
    ).stdout
  } catch (err) {
    if (!(err instanceof GitExecError)) throw err
    stdout = ''
  }

  if (stdout.trim().length > 0) {
    return stdout
  }

  if (hideWhitespace) {
    // -w swallowed the change. The whole-file synthesis below exists for
    // untracked files; a file that IS in HEAD only had whitespace changes,
    // so there is nothing to show.
    try {
      await execGit(['rev-parse', '--verify', '--quiet', `HEAD:${path}`], {
        cwd: repoPath,
        timeoutMs: 10_000
      })
      return ''
    } catch {
      // Not in HEAD (untracked) — fall through to the synthesis.
    }
  }

  try {
    const content = await readFile(safeJoin(repoPath, path))
    const text = content.toString('utf8')
    if (text.includes('\u0000')) {
      return `diff --git a/${path} b/${path}\nBinary files a/${path} and b/${path} differ\n`
    }
    const lines = text.split(/\r?\n/)
    if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
    const body = lines.map(l => `+${l}`).join('\n')
    return `diff --git a/${path} b/${path}\n--- /dev/null\n+++ b/${path}\n@@ -0,0 +1,${lines.length} @@\n${body}\n`
  } catch {
    return ''
  }
}

export async function getCommitFileDiff(
  repoPath: string,
  sha: string,
  path: string,
  hideWhitespace = false
): Promise<string> {
  const base = await commitBase(repoPath, sha)
  const args = ['diff', '--no-ext-diff']
  if (hideWhitespace) args.push('-w')
  args.push(base, sha, '-U3', '--', path)
  const result = await execGit(args, {
    cwd: repoPath,
    timeoutMs: 30_000
  })
  return result.stdout
}

const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'

export async function commitBase(repoPath: string, sha: string): Promise<string> {
  try {
    const out = await execGit(['rev-parse', '--verify', '--quiet', `${sha}^`], {
      cwd: repoPath,
      timeoutMs: 10_000
    })
    const parent = out.stdout.trim()
    return parent.length > 0 ? parent : EMPTY_TREE
  } catch (err) {
    if (err instanceof GitExecError) return EMPTY_TREE
    throw err
  }
}

export async function getCommitFileNames(
  repoPath: string,
  sha: string
): Promise<ReadonlyArray<{ path: string; oldPath?: string; code: string }>> {
  const base = await commitBase(repoPath, sha)
  const result = await execGit(
    ['diff', '--no-ext-diff', '--name-status', '-z', base, sha],
    { cwd: repoPath, timeoutMs: 30_000 }
  )
  return parseNameStatusZ(result.stdout)
}

export function parseNameStatusZ(
  output: string
): Array<{ path: string; oldPath?: string; code: string }> {
  const records = output.split('\0').filter(r => r.length > 0)
  const files: Array<{ path: string; oldPath?: string; code: string }> = []

  let i = 0
  while (i < records.length) {
    const code = records[i]
    const path = records[i + 1]
    if (path === undefined) break
    i += 2
    const kind = code[0]
    if ((kind === 'R' || kind === 'C') && records[i] !== undefined) {
      files.push({ path, oldPath: records[i], code })
      i++
    } else {
      files.push({ path, code })
    }
  }

  return files
}

async function filterIndexedPaths(
  repoPath: string,
  paths: ReadonlyArray<string>
): Promise<Set<string>> {
  if (paths.length === 0) return new Set()
  const result = await execGit(
    ['ls-files', '-z', '--end-of-options', ...paths],
    { cwd: repoPath, timeoutMs: 10_000 }
  )
  return new Set(result.stdout.split('\0').filter(p => p.length > 0))
}

export async function getPathsDiffText(
  repoPath: string,
  paths: ReadonlyArray<string>,
  statusByPath: ReadonlyMap<string, { untracked: boolean; oldPath?: string }>,
  hideWhitespace = false
): Promise<string> {
  if (paths.length === 0) return ''

  const candidates: string[] = []
  const synthesized: string[] = []
  for (const p of paths) {
    if (statusByPath.get(p)?.untracked === true) synthesized.push(p)
    else candidates.push(p)
  }

  const indexed = await filterIndexedPaths(repoPath, candidates)
  const tracked = candidates.filter(p => indexed.has(p))
  const stale = candidates.filter(p => !indexed.has(p))

  const parts: string[] = []
  if (tracked.length > 0) {
    const args = ['diff', '--no-ext-diff']
    if (hideWhitespace) args.push('-w')
    args.push('HEAD', '-U3', '--end-of-options', ...tracked)
    try {
      const r = await execGit(args, {
        cwd: repoPath,
        timeoutMs: 30_000,
        successExitCodes: new Set([0, 1])
      })
      parts.push(r.stdout)
    } catch (err) {
      if (!(err instanceof GitExecError)) throw err
      for (const p of tracked) parts.push(await getPathDiff(repoPath, p, undefined, hideWhitespace))
    }
  }
  for (const p of stale) {
    parts.push(await getPathDiff(repoPath, p, undefined, hideWhitespace))
  }
  for (const p of synthesized) {
    parts.push(await getPathDiff(repoPath, p, undefined, hideWhitespace))
  }

  return parts.join('')
}

/**
 * Parses `git diff --check` output lines of the form
 * `path:line: message` (trailing whitespace, conflict markers, etc.).
 */
export function parseDiffCheckOutput(stdout: string): DiffCheck[] {
  const checks: DiffCheck[] = []
  for (const m of stdout.matchAll(/^(.+?):(\d+): (.+)$/gm)) {
    const line = Number.parseInt(m[2] ?? '', 10)
    if (!Number.isFinite(line) || line <= 0) continue
    checks.push({ line, message: (m[3] ?? '').trim() })
  }
  return checks
}

/**
 * "Diff check marks" (GitHub Desktop's diff-check) — whitespace errors and
 * leftover conflict markers in the working tree vs HEAD, per file.
 */
export async function getDiffChecks(
  repoPath: string,
  path?: string
): Promise<DiffCheck[]> {
  const args = ['diff', '--no-ext-diff', '--check', 'HEAD']
  if (path !== undefined && path.length > 0) args.push('--', path)
  try {
    const r = await execGit(args, {
      cwd: repoPath,
      timeoutMs: 30_000,
      successExitCodes: new Set([0, 1, 2])
    })
    return parseDiffCheckOutput(r.stdout)
  } catch (err) {
    if (err instanceof GitExecError) {
      return parseDiffCheckOutput(err.result.stdout)
    }
    throw err
  }
}

/**
 * Stage exactly the selected lines of a file (GD's line-level diff selection
 * feeding the assisted-commit flow): the caller builds the patch with
 * buildSelectionPatch; `--recount` lets git fix hunk counts, `-` reads the
 * patch from stdin.
 */
export async function applySelectionPatch(
  repoPath: string,
  patch: string
): Promise<string> {
  const r = await execGit(['apply', '--cached', '--recount', '-'], {
    cwd: repoPath,
    timeoutMs: 30_000,
    input: patch
  })
  return r.stdout
}
