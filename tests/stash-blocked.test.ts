import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync
} from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import {
  STASH_MESSAGE_LIMIT,
  capStashMessage,
  classifyStashApplyError
} from '../src/shared/stash'
import {
  stashDiscardCollisions,
  stashSetAsideCollisions
} from '../src/main/git/stash'

describe('classifyStashApplyError', () => {
  it('recognizes the index collision git reports for --index restores', () => {

    const stderr = [
      'error: build.bat: already exists in index',
      'error: conflicts in index. Try without --index.',
      'On branch master',
      'nothing to commit, working tree clean'
    ].join('\n')
    const failure = classifyStashApplyError(stderr, '')
    expect(failure).not.toBeNull()
    expect(failure?.kind).toBe('index-conflict')
    expect(failure?.paths).toEqual(['build.bat'])
    expect(failure?.message).toContain('already exists in index')
  })

  it('recognizes an untracked-file collision and collects every path', () => {
    const stderr = [
      'build.bat already exists, no checkout',
      'scripts/run.sh already exists, no checkout',
      'error: could not restore untracked files from stash',
      'On branch master'
    ].join('\n')
    const failure = classifyStashApplyError(stderr, '')
    expect(failure?.kind).toBe('untracked-collision')
    expect(failure?.paths).toEqual(['build.bat', 'scripts/run.sh'])
  })

  it('reads the error: prefix git actually prints on untracked collisions', () => {
    const stderr = [
      'error: build.bat already exists, no checkout',
      'error: scripts/run.sh already exists, no checkout',
      'error: could not restore untracked files from stash'
    ].join('\n')
    const failure = classifyStashApplyError(stderr, '')
    expect(failure?.kind).toBe('untracked-collision')
    expect(failure?.paths).toEqual(['build.bat', 'scripts/run.sh'])
  })

  it('recognizes local changes left behind by a partial apply', () => {
    const stderr = [
      'error: Your local changes to the following files would be overwritten by merge:',
      '\tREADME.md',
      '\tsrc/app.ts',
      'Please commit your changes or stash them before you merge.',
      'Aborting'
    ].join('\n')
    const failure = classifyStashApplyError(stderr, '')
    expect(failure?.kind).toBe('local-changes')
    expect(failure?.paths).toEqual(['README.md', 'src/app.ts'])
  })

  it('stops the overwritten-merge list at the first plain line', () => {
    const stderr = [
      'error: Your local changes to the following files would be overwritten by merge:',
      '\tREADME.md',
      'Please commit your changes or stash them before you merge.',
      '\tnot-a-path.txt'
    ].join('\n')
    const failure = classifyStashApplyError(stderr, '')
    expect(failure?.paths).toEqual(['README.md'])
  })

  it('prefers the untracked collision over overwritten-merge text', () => {

    const output = [
      'error: Your local changes to the following files would be overwritten by merge:',
      '\tREADME.md',
      'Please commit your changes or stash them before you merge.',
      'Aborting',
      'build.bat already exists, no checkout',
      'error: could not restore untracked files from stash'
    ].join('\n')
    const failure = classifyStashApplyError('', output)
    expect(failure?.kind).toBe('untracked-collision')
    expect(failure?.paths).toEqual(['build.bat'])
  })

  it('returns null for unrelated git output', () => {
    expect(classifyStashApplyError('', 'Already up to date.')).toBeNull()
    expect(
      classifyStashApplyError(
        'CONFLICT (content): Merge conflict in a.txt',
        ''
      )
    ).toBeNull()
    expect(classifyStashApplyError('', 'On branch main')).toBeNull()
    expect(classifyStashApplyError('', '')).toBeNull()
    expect(classifyStashApplyError('   ', '\n  ')).toBeNull()
  })

  it('caps the raw message at the shared limit', () => {
    const stderr = `error: build.bat: already exists in index\n${'y'.repeat(
      STASH_MESSAGE_LIMIT + 500
    )}`
    const failure = classifyStashApplyError(stderr, '')
    expect(failure?.message.length).toBeLessThanOrEqual(
      STASH_MESSAGE_LIMIT + 1 
    )
    expect(failure?.message.endsWith('…')).toBe(true)
  })
})

describe('capStashMessage', () => {
  it('trims and leaves short output untouched', () => {
    expect(capStashMessage('  error: boom  ')).toBe('error: boom')
  })

  it('truncates long output with an ellipsis', () => {
    const capped = capStashMessage('x'.repeat(STASH_MESSAGE_LIMIT + 10))
    expect(capped.length).toBe(STASH_MESSAGE_LIMIT + 1)
    expect(capped.endsWith('…')).toBe(true)
  })
})

describe('stash collision file helpers', () => {
  it('renames colliding files aside, suffixing existing backups', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'aspen-stash-aside-'))
    writeFileSync(join(dir, 'build.bat'), 'local\n')
    writeFileSync(join(dir, 'build.bat.stash-backup'), 'older\n')

    const moved = await stashSetAsideCollisions(dir, [
      'build.bat',
      'missing.txt'
    ])
    expect(moved).toEqual(['build.bat.stash-backup.2'])
    expect(readFileSync(join(dir, 'build.bat.stash-backup.2'), 'utf8')).toBe(
      'local\n'
    )
    expect(readFileSync(join(dir, 'build.bat.stash-backup'), 'utf8')).toBe(
      'older\n'
    )
    expect(existsSync(join(dir, 'build.bat'))).toBe(false)

    expect(existsSync(join(dir, 'missing.txt'))).toBe(false)
  })

  it('discards colliding files and directories', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'aspen-stash-discard-'))
    mkdirSync(join(dir, 'nested'), { recursive: true })
    writeFileSync(join(dir, 'nested/deep.txt'), 'x\n')
    writeFileSync(join(dir, 'build.bat'), 'local\n')

    await stashDiscardCollisions(dir, ['build.bat', 'nested', 'missing.txt'])
    expect(existsSync(join(dir, 'build.bat'))).toBe(false)
    expect(existsSync(join(dir, 'nested'))).toBe(false)
  })

  it('refuses paths outside the repository', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'aspen-stash-escape-'))
    await expect(stashSetAsideCollisions(dir, ['../evil.txt'])).rejects.toThrow(
      /outside the repository/
    )
    await expect(
      stashDiscardCollisions(dir, ['../evil.txt'])
    ).rejects.toThrow(/outside the repository/)
  })

  it('rolls back already-moved files when a later rename fails', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'aspen-stash-rollback-'))
    writeFileSync(join(dir, 'a.txt'), 'a\n')
    // Make the second file un-renamable by putting it under a read-only
    // directory: rename fails with EACCES regardless of the suffix loop.
    const sub = join(dir, 'ro')
    mkdirSync(sub, { recursive: true })
    writeFileSync(join(sub, 'b.txt'), 'b\n')
    chmodSync(sub, 0o555)

    try {
      await expect(
        stashSetAsideCollisions(dir, ['a.txt', 'ro/b.txt'])
      ).rejects.toThrow(/Could not move ro\/b\.txt aside/)

      // The first file must be back where it started, not left as a backup.
      expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('a\n')
      expect(existsSync(join(dir, 'a.txt.stash-backup'))).toBe(false)
    } finally {
      chmodSync(sub, 0o755)
    }
  })
})