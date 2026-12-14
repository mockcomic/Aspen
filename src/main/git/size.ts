import { stat } from 'fs/promises'
import { join } from 'path'
import type { LargeFile } from '../../shared/models'
import { getStatus } from './status'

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

    }
  }
  return out
}