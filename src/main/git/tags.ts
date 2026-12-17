import type { TagInfo } from '../../shared/models'
import { execGit, GitExecError } from './exec'

export async function listTags(repoPath: string): Promise<TagInfo[]> {
  const result = await execGit(
    [
      'for-each-ref',
      '--format=%(refname:short)\t%(objectname)\t%(creatordate:iso-strict)',
      'refs/tags/'
    ],
    { cwd: repoPath, timeoutMs: 15_000 }
  )
  return result.stdout
    .split(/\r?\n/)
    .filter(line => line.trim().length > 0)
    .map(line => {
      const [name, sha, date] = line.split('\t')
      return {
        name: (name ?? '').trim(),
        sha: (sha ?? '').trim(),
        date: (date ?? '').trim()
      }
    })
    .filter(tag => tag.name.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name))
}

function validateTagName(name: string): string {
  const trimmed = name.trim()
  if (trimmed.length === 0) {
    throw new Error('Tag name cannot be empty.')
  }
  if (/\s/.test(trimmed)) {
    throw new Error('Tag names cannot contain spaces.')
  }
  if (trimmed.startsWith('-')) {
    throw new Error('Tag names cannot start with "-".')
  }
  return trimmed
}

export async function createTag(
  repoPath: string,
  name: string,
  targetSha: string
): Promise<void> {
  const trimmed = validateTagName(name)
  const sha = targetSha.trim()
  if (sha.length === 0) {
    throw new Error('Pick the commit the tag should point at.')
  }
  try {
    await execGit(['rev-parse', '--verify', '--end-of-options', `${sha}^{commit}`], {
      cwd: repoPath,
      timeoutMs: 10_000
    })
  } catch (err) {
    if (err instanceof GitExecError) {
      throw new Error(`"${sha}" is not a commit in this repository.`)
    }
    throw err
  }
  const existing = await execGit(['tag', '--list', '--', trimmed], {
    cwd: repoPath,
    timeoutMs: 10_000
  })
  if (existing.stdout.trim().length > 0) {
    throw new Error(`Tag "${trimmed}" already exists.`)
  }
  await execGit(['tag', '-a', '-m', '', '--', trimmed, sha], {
    cwd: repoPath,
    timeoutMs: 15_000
  })
}

export async function deleteTag(repoPath: string, name: string): Promise<void> {
  const trimmed = validateTagName(name)
  await execGit(['tag', '-d', '--', trimmed], {
    cwd: repoPath,
    timeoutMs: 15_000
  })
}