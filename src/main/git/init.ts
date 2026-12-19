import { existsSync, readdirSync, statSync } from 'fs'
import { writeFile } from 'fs/promises'
import { join } from 'path'
import type { Repository } from '../../shared/models'
import { addRepository, getPublicSettings } from '../settings'
import { execGit } from './exec'

const INVALID_NAME_CHARS_WIN = /[\\/:*?"<>|\x00-\x1f]/
const INVALID_NAME_CHARS_POSIX = /[/:\x00-\x1f]/

export function assertValidFolderName(name: string): string {
  const trimmed = name.trim()
  if (trimmed.length === 0) {
    throw new Error('Enter a repository name.')
  }
  const invalid =
    process.platform === 'darwin' ? INVALID_NAME_CHARS_POSIX : INVALID_NAME_CHARS_WIN
  if (invalid.test(trimmed) || trimmed === '.' || trimmed === '..') {
    throw new Error(
      'That name cannot be a folder here — avoid slashes and reserved characters.'
    )
  }
  return trimmed
}

export interface PreparedFolder {
  readonly destination: string
  readonly name: string
}

export async function prepareRepositoryFolder(
  parentDir: string,
  name: string
): Promise<PreparedFolder> {
  const trimmed = assertValidFolderName(name)
  if (!existsSync(parentDir) || !statSync(parentDir).isDirectory()) {
    throw new Error(`Parent folder does not exist: ${parentDir}`)
  }
  const target = join(parentDir, trimmed)
  if (existsSync(target) && readdirSync(target).length > 0) {
    throw new Error(
      `A folder named ${trimmed} already exists and is not empty:\n${target}`
    )
  }
  return { destination: target, name: trimmed }
}

export function sanitizeInitBranch(value: string | undefined): string {
  const trimmed = (value ?? '').trim()
  if (trimmed.length === 0) return 'main'
  return /^[A-Za-z0-9][A-Za-z0-9._\-/]*$/.test(trimmed) ? trimmed : 'main'
}

export async function createLocalRepository(
  parentDir: string,
  name: string,
  addReadme: boolean
): Promise<Repository> {
  const { destination: target, name: folder } = await prepareRepositoryFolder(
    parentDir,
    name
  )

  const branch = sanitizeInitBranch((await getPublicSettings()).defaultBranch)
  await execGit(['init', '--quiet', '-b', branch, target], {
    cwd: parentDir,
    timeoutMs: 30_000
  })
  if (addReadme) {
    await writeFile(join(target, 'README.md'), `# ${folder}\n`, 'utf8')
    await execGit(['add', 'README.md'], { cwd: target, timeoutMs: 20_000 })
  }
  return addRepository(target)
}
