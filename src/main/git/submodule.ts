import type { SubmoduleEntry } from '../../shared/submodule'
import { parseSubmoduleStatus } from '../../shared/submodule'
import { execGit } from './exec'

/** `git submodule status --recursive` parsed into entries. */
export async function getSubmoduleStatus(
  repoPath: string
): Promise<SubmoduleEntry[]> {
  const r = await execGit(['submodule', 'status', '--recursive'], {
    cwd: repoPath,
    timeoutMs: 30_000,
    successExitCodes: new Set([0, 1])
  })
  return parseSubmoduleStatus(r.stdout + r.stderr)
}

/**
 * GD's updateSubmodulesAfterOperation: `git submodule update --init
 * --recursive`. Best-effort — callers catch and report.
 */
export async function updateSubmodules(repoPath: string): Promise<string> {
  const r = await execGit(['submodule', 'update', '--init', '--recursive'], {
    cwd: repoPath,
    timeoutMs: 300_000
  })
  return (r.stdout + r.stderr).trim()
}