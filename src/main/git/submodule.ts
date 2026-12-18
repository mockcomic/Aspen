import type { SubmoduleEntry } from '../../shared/submodule'
import { parseSubmoduleStatus } from '../../shared/submodule'
import { execGit } from './exec'

export async function getSubmoduleStatus(
  repoPath: string
): Promise<SubmoduleEntry[]> {
  const r = await execGit(['submodule', 'status', '--recursive'], {
    cwd: repoPath,
    timeoutMs: 30_000,
    successExitCodes: new Set([0, 1])
  })
  const out = r.stdout
  const err = r.stderr
  const text =
    err.length === 0 || out.endsWith('\n') || out.length === 0
      ? out + err
      : `${out}\n${err}`
  return parseSubmoduleStatus(text)
}

export async function updateSubmodules(repoPath: string): Promise<string> {
  const r = await execGit(['submodule', 'update', '--init', '--recursive'], {
    cwd: repoPath,
    timeoutMs: 300_000
  })
  return (r.stdout + r.stderr).trim()
}