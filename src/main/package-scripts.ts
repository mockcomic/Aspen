import { readFile, stat } from 'fs/promises'
import { join } from 'path'
import type { InstallNeed, PackageScript, PackageScripts, PackageManager } from '../shared/scripts'
import { verifyRepository } from './git/sync'

/**
 * Reading a repository's package.json scripts for the Scripts desk: the list,
 * which manager runs them, and whether the dependencies they need are there.
 *
 * Like src/main/terminal.ts, the interesting logic is pure ({@link
 * parsePackageScripts}, {@link detectPackageManager}, {@link
 * detectInstallNeed}) and the IO wrapper at the bottom is the surface
 * src/main/ipc.ts wires to IPC — the whole module is unit-testable without a
 * real repository.
 */

/** One lockfile marker above its manager; the first present one wins. */
const LOCKFILE_PRIORITY: ReadonlyArray<readonly [string, PackageManager]> = [
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['package-lock.json', 'npm']
]

/**
 * Files that prove an install ran, newest mtime winning: each manager's own
 * state file, plus Yarn 2+'s (present under both the `pnp` and
 * `node-modules` linkers). A manager whose marker this list does not know
 * (Yarn classic) costs nothing — the `node_modules` directory mtime is the
 * fallback below.
 */
const INSTALL_MARKERS: ReadonlyArray<string> = [
  'node_modules/.package-lock.json',
  'node_modules/.modules.yaml',
  'node_modules/.installstate',
  '.yarn/install-state.gz'
]

/** package.json sections whose presence means the project needs an install. */
const DEPENDENCY_FIELDS: ReadonlyArray<string> = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies'
]

/**
 * Whether the manifest asks for an install: any dependency section with
 * something in it, or a workspace list — `workspaces` (npm and Yarn, as an
 * array or the `{ packages }` form) names children even when the root itself
 * declares nothing. pnpm keeps its list in pnpm-workspace.yaml, so the IO
 * layer looks for that file separately.
 */
function wantsInstall(doc: Record<string, unknown>): boolean {
  for (const field of DEPENDENCY_FIELDS) {
    const value = doc[field]
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      if (Object.keys(value as Record<string, unknown>).length > 0) return true
    }
  }
  const workspaces = doc.workspaces
  if (Array.isArray(workspaces)) return workspaces.length > 0
  if (workspaces !== null && typeof workspaces === 'object') {
    const packages = (workspaces as { packages?: unknown }).packages
    if (Array.isArray(packages)) return packages.length > 0
  }
  return false
}

/** The manager named by a `packageManager` field: `pnpm@9.12.0+sha512…`. */
const DECLARED_MANAGER = /^([a-z]+)@/

/**
 * Which manager verb a Run press should type. A `packageManager` field is the
 * author's explicit intent and outranks a leftover lockfile from a migrated
 * repo; after it, bun > pnpm > yarn > npm — the most specific lockfile wins
 * when several are present — and a folder with none defaults to npm, the only
 * manager guaranteed by the scripts themselves.
 */
export function detectPackageManager(
  presentFiles: ReadonlySet<string>,
  declared: PackageManager | null = null
): PackageManager {
  if (declared !== null) return declared
  for (const [file, manager] of LOCKFILE_PRIORITY) {
    if (presentFiles.has(file)) return manager
  }
  return 'npm'
}

/**
 * The `PackageManager` a `packageManager` value names, or null for anything
 * else: a missing or non-string field, an unparseable spelling, or a manager
 * the desk cannot run (`deno@1`, `@scope/tool@1`). Null means "fall back to
 * the lockfiles", not "npm".
 */
export function declaredPackageManager(value: unknown): PackageManager | null {
  if (typeof value !== 'string') return null
  const name = DECLARED_MANAGER.exec(value)?.[1]
  return name === 'npm' || name === 'pnpm' || name === 'yarn' || name === 'bun'
    ? name
    : null
}

export interface ParsedPackageJson {
  readonly scripts: ReadonlyArray<PackageScript>
  readonly error: string | null
  /** The declared manager, when the field names one the desk can run. */
  readonly declaredManager: PackageManager | null
  /**
   * Whether an install has anything to fetch: a dependency section with
   * content, or a workspace list (see {@link wantsInstall}).
   */
  readonly needsInstall: boolean
}

/**
 * Walk the raw JSON text to find the byte offset where the `"scripts"` object
 * starts (the `{` after `"scripts":`). Returns -1 if not found. This is used
 * by the key-position recovery below so we only search inside the scripts
 * object, not the whole file.
 */
function findScriptsObjectStart(text: string): number {
  const needle = '"scripts"'
  let i = 0
  while (i < text.length) {
    const at = text.indexOf(needle, i)
    if (at === -1) return -1
    // Skip over the string literal (handle escapes).
    let j = at + needle.length
    // Must be followed by optional whitespace then `:`.
    while (j < text.length && /\s/.test(text[j]!)) j++
    if (text[j] !== ':') { i = at + 1; continue }
    j++ // skip ':'
    while (j < text.length && /\s/.test(text[j]!)) j++
    if (text[j] === '{') return j
    // Not an object — keep searching.
    i = at + 1
  }
  return -1
}

/**
 * Find the byte offset of a key inside the scripts object starting at
 * `start`. Walks the text tracking string boundaries and brace depth so that
 * a key like `"name"` is matched at a key position (followed by `:`), not
 * somewhere in a value string. Returns -1 if not found.
 */
function findKeyPosition(text: string, start: number, key: string): number {
  // The needle must match the key AS WRITTEN IN THE FILE: JSON.stringify
  // escapes the name exactly like the source text does (quotes, backslashes,
  // control chars), so a key named `"a"` produces the needle "\"a\"" and
  // matches the raw \"a\" sequence instead of never matching.
  const needle = JSON.stringify(key)
  let depth = 0
  let i = start
  let inString = false
  let escape = false
  let lastKeyAt = -1
  while (i < text.length) {
    const ch = text[i]!
    if (escape) { escape = false; i++; continue }
    if (ch === '\\' && inString) { escape = true; i++; continue }
    if (ch === '"') {
      if (!inString) {
        // Start of a string — check if it's our key followed by `:`.
        if (text.startsWith(needle, i)) {
          let j = i + needle.length
          while (j < text.length && /\s/.test(text[j]!)) j++
          if (text[j] === ':') {
            lastKeyAt = i
            // Skip past this string.
            i = j
            inString = false
            continue
          }
        }
        inString = true
        i++
        continue
      } else {
        // End of a string.
        inString = false
        i++
        continue
      }
    }
    if (!inString) {
      if (ch === '{') depth++
      else if (ch === '}') {
        if (depth === 0) break // closed the scripts object
        depth--
      }
    }
    i++
  }
  return lastKeyAt
}

/**
 * The `scripts` entries of one package.json's text, in file order, plus the
 * two facts the install check needs from the same parse. A malformed file
 * answers the reason instead of throwing (a watcher-driven refresh must not
 * toast per keystroke-save); anything that is not a string-valued entry is
 * skipped — npm itself ignores those, and one junk row should not hide the
 * usable ones.
 */
export function parsePackageScripts(json: string): ParsedPackageJson {
  // npm strips a UTF-8 BOM when it reads package.json; JSON.parse does not,
  // and Windows editors add BOMs routinely. Match npm, or those projects
  // silently lose the whole desk.
  const text = json.charCodeAt(0) === 0xfeff ? json.slice(1) : json
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch (err) {
    return {
      scripts: [],
      error: `package.json is not valid JSON (${err instanceof Error ? err.message : String(err)}).`,
      declaredManager: null,
      needsInstall: false
    }
  }
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
    return {
      scripts: [],
      error: 'package.json is not a JSON object.',
      declaredManager: null,
      needsInstall: false
    }
  }
  const raw = doc as Record<string, unknown>
  const declaredManager = declaredPackageManager(raw.packageManager)
  const needsInstall = wantsInstall(raw)
  const scripts = raw.scripts
  if (scripts === undefined || scripts === null) {
    return { scripts: [], error: null, declaredManager, needsInstall }
  }
  if (typeof scripts !== 'object' || Array.isArray(scripts)) {
    return {
      scripts: [],
      error: 'package.json has no “scripts” object.',
      declaredManager,
      needsInstall
    }
  }
  const entries: PackageScript[] = []
  // Object.keys hoists integer-like keys to the front, which would silently
  // reorder the desk against the "in file order" contract (a script named
  // "2" is legal npm). Recover file order from the raw text positions: walk
  // the text tracking string offsets and brace depth, recording each key's
  // offset at its `"key":` site, then sort on those offsets.
  const scriptStart = findScriptsObjectStart(text)
  const withPos = Object.keys(scripts as Record<string, unknown>).map(name => {
    const pos = scriptStart === -1 ? Number.MAX_SAFE_INTEGER : findKeyPosition(text, scriptStart, name)
    return { name, pos: pos === -1 ? Number.MAX_SAFE_INTEGER : pos }
  })
  withPos.sort((a, b) => a.pos - b.pos)
  for (const { name } of withPos) {
    const command = (scripts as Record<string, unknown>)[name]
    if (typeof command === 'string') entries.push({ name, command })
  }
  return { scripts: entries, error: null, declaredManager, needsInstall }
}

export interface InstallSignals {
  /**
   * Whether there is anything for an install to fetch: a dependency section,
   * a workspace list, or a pnpm-workspace.yaml beside the manifest.
   */
  readonly needsInstall: boolean
  /** True only when node_modules and every install marker are confirmed absent. */
  readonly installStateMissing: boolean
  /**
   * The newest install-state mtime — a marker file, else the node_modules
   * directory — or null when none could be read.
   */
  readonly installedMs: number | null
  /** The newer of package.json and the detected lockfile, or null. */
  readonly manifestMs: number | null
}

/**
 * Whether `<manager> install` should run before any script. A project with
 * nothing to fetch has nothing to install; an install state older than the
 * manifest means the project was edited or pulled since it was built.
 * Unreadable inputs answer `none` and an unconfirmed absence does not count
 * as missing: the desk warns on what it can prove and otherwise stays out of
 * the way.
 */
export function detectInstallNeed(signals: InstallSignals): InstallNeed {
  if (!signals.needsInstall) return 'none'
  if (signals.installedMs === null) return signals.installStateMissing ? 'missing' : 'none'
  if (signals.manifestMs !== null && signals.manifestMs > signals.installedMs) return 'stale'
  return 'none'
}

/**
 * What one root-level stat answered: its mtime, whether it is a directory, and
 * whether the filesystem says the path is genuinely *absent* as opposed to
 * merely unreadable.
 */
interface Probe {
  readonly ms: number | null
  readonly isDirectory: boolean
  readonly absent: boolean
}

async function probe(path: string): Promise<Probe> {
  try {
    const info = await stat(path)
    return { ms: info.mtimeMs, isDirectory: info.isDirectory(), absent: false }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    // ENOENT/ENOTDIR are the "not there" answers. EACCES, a Windows sharing
    // violation or AV interference say nothing about whether it exists.
    return { ms: null, isDirectory: false, absent: code === 'ENOENT' || code === 'ENOTDIR' }
  }
}

/** One lockfile present in a repository root, with the mtime the staleness
 *  comparison needs. */
interface LockfileState {
  readonly file: string
  readonly manager: PackageManager
  readonly mtimeMs: number
}

async function lockfileStates(repoPath: string): Promise<LockfileState[]> {
  const states: LockfileState[] = []
  for (const [file, manager] of LOCKFILE_PRIORITY) {
    const found = await probe(join(repoPath, file))
    // A directory named like a lockfile is not one; only real files count.
    if (found.ms !== null && !found.isDirectory) states.push({ file, manager, mtimeMs: found.ms })
  }
  return states
}

/** The newest of a few mtimes, ignoring the ones that could not be read. */
function newest(...values: ReadonlyArray<number | null>): number | null {
  let top: number | null = null
  for (const value of values) if (value !== null && (top === null || value > top)) top = value
  return top
}

/**
 * Everything {@link detectInstallNeed} needs that the manifest does not say:
 * the mtimes of node_modules and each install marker. Read in parallel and at
 * the root only — never recursed into, since a real install is hundreds of
 * thousands of entries — and only for a project that needs an install at all,
 * so a scripts-only manifest pays one extra stat and every other repository
 * none.
 */
async function installSignals(
  repoPath: string,
  needsInstall: boolean,
  manifestMs: number | null,
  lockfiles: ReadonlyArray<LockfileState>,
  manager: PackageManager
): Promise<InstallSignals> {
  const [nodeModules, markers] = await Promise.all([
    probe(join(repoPath, 'node_modules')),
    Promise.all(INSTALL_MARKERS.map(marker => probe(join(repoPath, marker))))
  ])
  const markerMs = newest(...markers.map(m => (m.ms !== null && !m.isDirectory ? m.ms : null)))
  return {
    needsInstall,
    installStateMissing: nodeModules.absent && markers.every(m => m.absent),
    // The directory's own mtime is the fallback for a manager with no marker
    // above (Yarn classic) and for an install that predates them.
    installedMs: markerMs ?? (nodeModules.isDirectory ? nodeModules.ms : null),
    // Only the lockfile of the manager actually in charge: a leftover
    // yarn.lock beside a pnpm repo is not a reason to reinstall.
    manifestMs: newest(
      manifestMs,
      ...lockfiles.filter(s => s.manager === manager).map(s => s.mtimeMs)
    )
  }
}

/**
 * The IPC entry point: validates the folder exactly like the other repo
 * verbs, then reads `<root>/package.json`. A missing file is not an error —
 * the vast majority of repositories have none, and the desk simply hides the
 * Scripts tab for them.
 */
export async function getPackageScripts(repoPath: string): Promise<PackageScripts> {
  await verifyRepository(repoPath)
  const lockfiles = await lockfileStates(repoPath)
  const present = new Set(lockfiles.map(state => state.file))
  const manifest = await probe(join(repoPath, 'package.json'))
  let json: string
  try {
    json = await readFile(join(repoPath, 'package.json'), 'utf8')
  } catch (err) {
    // Absent is normal (most repos have none). Anything else — a lock, a
    // permission hold, AV interference on Windows — is worth explaining,
    // not pretending the file isn't there. Without the text there is no
    // declared manager either, so detection falls back to the lockfiles.
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return { manager: detectPackageManager(present), scripts: [], error: null, install: 'none' }
    }
    return {
      manager: detectPackageManager(present),
      scripts: [],
      error: `Could not read package.json (${err instanceof Error ? err.message : String(err)}).`,
      install: 'none'
    }
  }
  const parsed = parsePackageScripts(json)
  const manager = detectPackageManager(present, parsed.declaredManager)
  // A workspace root installs even when its own manifest declares nothing:
  // npm and Yarn say so in `workspaces` (seen by the parser), pnpm in
  // pnpm-workspace.yaml, which only this file's IO layer can see. Checked
  // last, so a project with dependencies never pays the extra stat — and
  // never at all for a malformed manifest, whose own banner is the message.
  const pnpmWorkspace = await probe(join(repoPath, 'pnpm-workspace.yaml'))
  const needsInstall =
    parsed.error === null &&
    (parsed.needsInstall ||
      (pnpmWorkspace.ms !== null && !pnpmWorkspace.isDirectory))
  const install = needsInstall
    ? detectInstallNeed(
        await installSignals(repoPath, needsInstall, manifest.ms, lockfiles, manager)
      )
    : 'none'
  return { manager, scripts: parsed.scripts, error: parsed.error, install }
}
