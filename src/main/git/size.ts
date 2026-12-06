import { stat } from 'fs/promises'
import { join } from 'path'
import type { LargeFile } from '../../shared/models'
import { getStatus } from './status'

/**
 * Lists working-tree files above `limitMb` (GitHub's push limit by default),
 * capped at 20 entries. Used by the commit flow's files-too-large guard.
 */
export async function getLargeFiles(
  repoPath: string,
  limitMb = 100
): Promise<LargeFile[]> {
  const status = await getStatus(repoPath)
  const limitBytes = limitMb * 1024 * 1024
  const out: LargeFile[] = []
  for (const file of status.files) {
    if (out.length >= 20) break
    try {
      const s = await stat(join(repoPath, file.path))
      if (s.isFile() && s.size > limitBytes) {
        out.push({
          path: file.path,
          sizeMb: Math.round(s.size / (1024 * 1024))
        })
      }
    } catch {
      // Deleted-since-status or unreadable: skip.
    }
  }
  return out
}