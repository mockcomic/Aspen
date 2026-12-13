import { readFile } from 'fs/promises'
import { join } from 'path'
import { detectLfsAttributes } from '../../shared/git-lfs'
import { execGit } from './exec'

export interface LfsStatus {

  readonly hasAttributes: boolean

  readonly installed: boolean
  readonly version: string | null
}

export async function checkLfs(repoPath: string): Promise<LfsStatus> {
  let hasAttributes = false
  try {
    const text = await readFile(join(repoPath, '.gitattributes'), 'utf8')
    hasAttributes = detectLfsAttributes(text)
  } catch {

  }
  let installed = false
  let version: string | null = null
  try {
    const r = await execGit(['lfs', 'version'], {
      cwd: repoPath,
      timeoutMs: 10_000
    })
    installed = true
    version = r.stdout.trim().length > 0 ? r.stdout.trim() : null
  } catch {
    installed = false
  }
  return { hasAttributes, installed, version }
}

export async function initLfs(repoPath: string): Promise<string> {
  const r = await execGit(['lfs', 'install', '--local'], {
    cwd: repoPath,
    timeoutMs: 30_000
  })
  return (r.stdout + r.stderr).trim()
}