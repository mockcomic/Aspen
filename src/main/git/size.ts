import { stat } from 'fs/promises'
import { join } from 'path'
import type { LargeFile } from '../../shared/models'
import { execGit } from './exec'
import { getStatus } from './status'

export function displaySizeMb(bytes: number): number {
  const mb = bytes / (1024 * 1024)
  if (!Number.isFinite(mb) || mb <= 0) return 0
  if (mb >= 10) return Math.ceil(mb)
  if (mb >= 0.1) return Math.ceil(mb * 10) / 10
  return Math.ceil(mb * 100) / 100
}

async function indexedBlobBytes(repoPath: string, path: string): Promise<number> {
  try {
    const result = await execGit(['cat-file', '-s', '--', `:${path}`], {
      cwd: repoPath,
      timeoutMs: 10_000,
      successExitCodes: new Set([0, 128])
    })
    if (result.exitCode !== 0) return 0
    const size = Number.parseInt(result.stdout.trim(), 10)
    return Number.isFinite(size) && size > 0 ? size : 0
  } catch {
    return 0
  }
}

export async function getLargeFiles(
  repoPath: string,
  limitMb = 100
): Promise<LargeFile[]> {
  const status = await getStatus(repoPath)
  const limitBytes = limitMb * 1024 * 1024
  const out: LargeFile[] = []
  for (const file of status.files) {
    if (file.kind === 'deleted') continue
    let worktree = 0
    try {
      const s = await stat(join(repoPath, ...file.path.split('/')))
      if (s.isFile()) worktree = s.size
    } catch {

    }
    const indexed = file.staged ? await indexedBlobBytes(repoPath, file.path) : 0
    const size = Math.max(worktree, indexed)
    if (size > limitBytes) {
      out.push({ path: file.path, sizeMb: displaySizeMb(size) })
    }
  }
  return out
}