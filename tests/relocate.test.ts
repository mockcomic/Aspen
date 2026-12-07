import { afterAll, describe, expect, it, vi } from 'vitest'
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync
} from 'fs'
import { tmpdir } from 'os'
import { basename, join } from 'path'

// settings.ts pulls electron for userData paths; point it at a temp dir.
vi.mock('electron', async () => {
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'aspen-settings-'))
  return {
    app: { getPath: () => dir },
    safeStorage: {
      isEncryptionAvailable: () => false,
      encryptString: (s: string) => s,
      decryptString: (s: string) => s
    }
  }
})

const { addRepository, relocateRepository, setRepositoryAlias } = await import(
  '../src/main/settings'
)
const { getLargeFiles } = await import('../src/main/git/size')
const { execGit } = await import('../src/main/git/exec')

const scratch = mkdtempSync(join(tmpdir(), 'aspen-relocate-'))
const cleanup: string[] = []

afterAll(() => {
  for (const dir of cleanup) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('setRepositoryAlias', () => {
  it('sets, updates and clears the alias', async () => {
    const dir = mkdtempSync(join(scratch, 'alias-'))
    cleanup.push(dir)
    const repo = await addRepository(dir)

    const aliased = await setRepositoryAlias(repo.id, 'My Alias')
    expect(aliased?.alias).toBe('My Alias')

    const cleared = await setRepositoryAlias(repo.id, '   ')
    expect(cleared?.alias).toBeUndefined()

    await expect(setRepositoryAlias('no-such-id', 'x')).resolves.toBeNull()
  })
})

describe('relocateRepository', () => {
  it('moves the folder and updates path + name', async () => {
    const src = mkdtempSync(join(scratch, 'src-'))
    cleanup.push(src)
    mkdirSync(join(src, 'inner'))
    writeFileSync(join(src, 'inner', 'a.txt'), 'hi')
    const repo = await addRepository(src)

    const dest = join(scratch, `moved-${Date.now()}`)
    expect(existsSync(dest)).toBe(false)

    const moved = await relocateRepository(repo.id, dest)
    expect(moved.path).toBe(dest)
    expect(moved.name).toBe(basename(dest))
    expect(existsSync(join(dest, 'inner', 'a.txt'))).toBe(true)
    expect(existsSync(src)).toBe(false)
    cleanup.push(dest)
  })

  it('rejects an existing destination, a missing repo, and bad ids', async () => {
    const src = mkdtempSync(join(scratch, 'src2-'))
    cleanup.push(src)
    const repo = await addRepository(src)
    const existing = mkdtempSync(join(scratch, 'dest-'))
    cleanup.push(existing)

    await expect(
      relocateRepository(repo.id, existing)
    ).rejects.toThrow(/already exists/)
    await expect(relocateRepository('no-such-id', src)).rejects.toThrow(
      /not found/
    )
    await expect(relocateRepository(repo.id, '   ')).rejects.toThrow(
      /new folder path/
    )
  })
})

describe('getLargeFiles', () => {
  it('flags files above the limit and stays empty at the real limit', async () => {
    const dir = mkdtempSync(join(scratch, 'big-'))
    cleanup.push(dir)
    await execGit(['init', '-q'], { cwd: dir })
    writeFileSync(join(dir, 'video.mp4'), 'x'.repeat(2048))

    const tiny = await getLargeFiles(dir, 0.0001) // ~105 bytes
    expect(tiny.map(f => f.path)).toContain('video.mp4')
    expect(tiny[0]?.sizeMb).toBe(0)

    const real = await getLargeFiles(dir) // GitHub's 100 MB default
    expect(real).toEqual([])
  })
})