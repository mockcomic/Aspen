import { mkdir, mkdtemp, rm, utimes, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  declaredPackageManager,
  detectInstallNeed,
  detectPackageManager,
  getPackageScripts,
  type InstallSignals
} from '../src/main/package-scripts'
import { installCommandLine, type InstallNeed } from '../src/shared/scripts'

/**
 * The Scripts desk's install check: which manager the desk types (declared
 * field first, lockfiles after), whether `<manager> install` has to run before
 * a script is worth pressing, and the line the Install row types.
 *
 * detectPackageManager / detectInstallNeed are pure; getPackageScripts runs
 * against real temporary folders whose mtimes are pinned with `utimes`, with
 * the repository guard mocked exactly like package-scripts.test.ts mocks it.
 */

vi.mock('../src/main/git/sync', () => ({
  verifyRepository: vi.fn(async () => {})
}))

/** Three times a day apart, so which one is newer is never a race. */
const OLDER = new Date(Date.UTC(2020, 0, 1, 0, 0, 0))
const MIDDLE = new Date(Date.UTC(2020, 0, 2, 0, 0, 0))
const NEWER = new Date(Date.UTC(2020, 0, 3, 0, 0, 0))

const DEPS = '{"scripts":{"dev":"vite"},"dependencies":{"vite":"^5.0.0"}}'

function signals(overrides: Partial<InstallSignals> = {}): InstallSignals {
  return {
    needsInstall: true,
    installStateMissing: false,
    installedMs: NEWER.getTime(),
    manifestMs: OLDER.getTime(),
    ...overrides
  }
}

describe('declaredPackageManager', () => {
  it('reads the Corepack spelling, version and hash and all', () => {
    expect(declaredPackageManager('npm@10.9.1')).toBe('npm')
    expect(declaredPackageManager('pnpm@9.12.0+sha512-abc')).toBe('pnpm')
    expect(declaredPackageManager('yarn@berry')).toBe('yarn')
    expect(declaredPackageManager('bun@1.1.38')).toBe('bun')
  })

  it('answers null — ask the lockfiles — for anything it cannot run', () => {
    expect(declaredPackageManager(undefined)).toBeNull()
    expect(declaredPackageManager(null)).toBeNull()
    expect(declaredPackageManager('npm')).toBeNull() // no version to act on
    expect(declaredPackageManager('deno@1.43.0')).toBeNull()
    expect(declaredPackageManager('@scope/tool@1.0.0')).toBeNull()
    expect(declaredPackageManager(7)).toBeNull()
  })
})

describe('detectPackageManager', () => {
  it('a declared manager outranks a leftover lockfile', () => {
    // The repo that moved to pnpm but never deleted yarn.lock.
    expect(detectPackageManager(new Set(['yarn.lock']), 'pnpm')).toBe('pnpm')
    expect(detectPackageManager(new Set(['package-lock.json']), 'bun')).toBe('bun')
    // Nothing declared, the lockfile order stands exactly as before.
    expect(detectPackageManager(new Set(['yarn.lock']), null)).toBe('yarn')
    expect(detectPackageManager(new Set(['package-lock.json']))).toBe('npm')
  })
})

describe('detectInstallNeed', () => {
  it('is silent for a manifest with nothing to fetch', () => {
    expect(
      detectInstallNeed(
        signals({ needsInstall: false, installedMs: null, installStateMissing: true })
      )
    ).toBe('none')
  })

  it('says missing when the install state is confirmed absent', () => {
    expect(detectInstallNeed(signals({ installedMs: null, installStateMissing: true }))).toBe(
      'missing'
    )
  })

  it('says none — not missing — when the state merely could not be read', () => {
    // An EACCES, a sharing violation, AV interference: the desk must not nag
    // about a node_modules it only failed to look at.
    expect(detectInstallNeed(signals({ installedMs: null, installStateMissing: false }))).toBe(
      'none'
    )
  })

  it('says stale when the manifest is newer than the install', () => {
    expect(
      detectInstallNeed(signals({ installedMs: OLDER.getTime(), manifestMs: NEWER.getTime() }))
    ).toBe('stale')
  })

  it('treats equal mtimes as installed', () => {
    expect(
      detectInstallNeed(signals({ installedMs: NEWER.getTime(), manifestMs: NEWER.getTime() }))
    ).toBe('none')
  })

  it('is none when the manifest mtime is unknown', () => {
    expect(detectInstallNeed(signals({ manifestMs: null }))).toBe('none')
  })
})

describe('installCommandLine', () => {
  it('types the install verb of the detected manager', () => {
    expect(installCommandLine('npm')).toBe('npm install')
    expect(installCommandLine('pnpm')).toBe('pnpm install')
    expect(installCommandLine('yarn')).toBe('yarn install')
    expect(installCommandLine('bun')).toBe('bun install')
  })
})

describe('getPackageScripts — the install check', () => {
  let root: string

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'aspen-install-'))
  })
  afterAll(async () => {
    await rm(root, { recursive: true, force: true })
  })

  /**
   * One repository with the given files and the given mtimes (a key naming a
   * directory sets that directory's own time). Parents come with the file
   * paths, so `'node_modules/.package-lock.json'` yields the directory too.
   */
  async function repo(
    files: Readonly<Record<string, string>>,
    times: Readonly<Record<string, Date>> = {}
  ): Promise<string> {
    const dir = await mkdtemp(join(root, 'r-'))
    for (const [name, contents] of Object.entries(files)) {
      const path = join(dir, name)
      await mkdir(join(path, '..'), { recursive: true })
      await writeFile(path, contents, 'utf8')
    }
    for (const [name, when] of Object.entries(times)) {
      await utimes(join(dir, name), when, when)
    }
    return dir
  }

  async function installOf(files: Record<string, string>, times: Record<string, Date> = {}): Promise<InstallNeed> {
    return (await getPackageScripts(await repo(files, times))).install
  }

  it('says missing when node_modules is not there at all', async () => {
    expect(await installOf({ 'package.json': DEPS, 'package-lock.json': '{}' })).toBe('missing')
  })

  it('says none once the install is as new as the manifest', async () => {
    expect(
      await installOf(
        { 'package.json': DEPS, 'package-lock.json': '{}', 'node_modules/.package-lock.json': '{}' },
        {
          'package.json': OLDER,
          'package-lock.json': OLDER,
          node_modules: NEWER,
          'node_modules/.package-lock.json': NEWER
        }
      )
    ).toBe('none')
  })

  it('says stale when the lockfile was touched after the install', async () => {
    expect(
      await installOf(
        { 'package.json': DEPS, 'package-lock.json': '{}', 'node_modules/.package-lock.json': '{}' },
        {
          'package.json': OLDER,
          node_modules: OLDER,
          'node_modules/.package-lock.json': OLDER,
          'package-lock.json': NEWER
        }
      )
    ).toBe('stale')
  })

  it('trusts the manager’s state file over the directory mtime', async () => {
    // A node_modules directory's mtime moves for unrelated reasons (a stray
    // file, an index rebuild); npm's own state file is the honest answer, and
    // without it this case would read as stale.
    expect(
      await installOf(
        { 'package.json': DEPS, 'package-lock.json': '{}', 'node_modules/.package-lock.json': '{}' },
        {
          'package.json': MIDDLE,
          'package-lock.json': MIDDLE,
          node_modules: OLDER,
          'node_modules/.package-lock.json': NEWER
        }
      )
    ).toBe('none')
  })

  it('falls back to the directory mtime when the manager keeps no state file', async () => {
    // Yarn classic: yarn.lock and node_modules, nothing inside to ask.
    expect(
      await installOf(
        { 'package.json': DEPS, 'yarn.lock': '' , 'node_modules/.yarn-integrity': '{}' },
        { 'package.json': OLDER, 'yarn.lock': OLDER, node_modules: NEWER }
      )
    ).toBe('none')
  })

  it('counts Yarn PnP state as an install, with no node_modules at all', async () => {
    expect(
      await installOf(
        { 'package.json': DEPS, 'yarn.lock': '', '.yarn/install-state.gz': 'gz' },
        { 'package.json': OLDER, 'yarn.lock': OLDER, '.yarn/install-state.gz': NEWER }
      )
    ).toBe('none')
  })

  it('is silent for a manifest with scripts but no dependencies', async () => {
    // devDependencies present but empty is still nothing to fetch.
    expect(
      await installOf({
        'package.json': '{"scripts":{"dev":"vite"},"devDependencies":{}}',
        'package-lock.json': '{}'
      })
    ).toBe('none')
  })

  it('counts a workspace root as needing an install', async () => {
    // No dependencies of its own, but the children are installed from here.
    expect(
      await installOf({
        'package.json': '{"scripts":{"build":"turbo build"},"workspaces":["packages/*"]}',
        'yarn.lock': ''
      })
    ).toBe('missing')
    expect(
      await installOf({
        'package.json': '{"scripts":{"build":"turbo build"},"workspaces":{"packages":["p/*"]}}',
        'package-lock.json': '{}'
      })
    ).toBe('missing')
    // pnpm keeps the list outside the manifest entirely.
    expect(
      await installOf({
        'package.json': '{"scripts":{"build":"turbo build"}}',
        'pnpm-workspace.yaml': "packages:\n  - 'packages/*'\n",
        'pnpm-lock.yaml': 'lockfileVersion: 9'
      })
    ).toBe('missing')
    // An empty list is as empty as an empty dependencies object.
    expect(
      await installOf({ 'package.json': '{"scripts":{"b":"x"},"workspaces":[]}', 'pnpm-lock.yaml': '' })
    ).toBe('none')
  })

  it('is silent for a malformed manifest, whose own banner says the reason', async () => {
    const result = await getPackageScripts(await repo({ 'package.json': '{oops' }))
    expect(result.install).toBe('none')
    expect(result.error).toMatch(/not valid JSON/)
  })

  it('types the declared manager even when the lockfile disagrees', async () => {
    const dir = await repo({
      'package.json':
        '{"packageManager":"pnpm@9.12.0+sha512-abc","scripts":{"dev":"vite"},"dependencies":{"vite":"^5.0.0"}}',
      'yarn.lock': ''
    })
    expect(await getPackageScripts(dir)).toEqual(
      expect.objectContaining({ manager: 'pnpm', install: 'missing' })
    )
  })
})
