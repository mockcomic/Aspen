import { readFile } from 'fs/promises'
import { join } from 'path'
import { detectLfsAttributes } from '../../shared/git-lfs'
import { execGit } from './exec'

export interface LfsStatus {
  /** The repo's .gitattributes routes files through the LFS filter. */
  readonly hasAttributes: boolean
  /** `git lfs version` succeeded (the binary + filters exist). */
  readonly installed: boolean
  readonly version: string | null
}

/** Probes .gitattributes for LFS filters and the git-lfs binary. */
export async function checkLfs(repoPath: string): Promise<LfsStatus> {
  let hasAttributes = false
  try {
    const text = await readFile(join(repoPath, '.gitattributes'), 'utf8')
    hasAttributes = detectLfsAttributes(text)
  } catch {
    // No .gitattributes (or unreadable): no LFS routing declared.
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

/** `git lfs install --local` — registers the filters/hooks for this repo. */
export async function initLfs(repoPath: string): Promise<string> {
  const r = await execGit(['lfs', 'install', '--local'], {
    cwd: repoPath,
    timeoutMs: 30_000
  })
  return (r.stdout + r.stderr).trim()
}