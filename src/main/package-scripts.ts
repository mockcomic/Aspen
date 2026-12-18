import { readFile, stat } from 'fs/promises'
import { join } from 'path'
import type { InstallNeed, PackageScript, PackageScripts, PackageManager } from '../shared/scripts'
import { verifyRepository } from './git/sync'


const LOCKFILE_PRIORITY: ReadonlyArray<readonly [string, PackageManager]> = [
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['package-lock.json', 'npm']
]

const INSTALL_MARKERS: ReadonlyArray<string> = [
  'node_modules/.package-lock.json',
  'node_modules/.modules.yaml',
  'node_modules/.installstate',
  '.yarn/install-state.gz'
]

const DEPENDENCY_FIELDS: ReadonlyArray<string> = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies'
]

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

const DECLARED_MANAGER = /^([a-z]+)@/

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
  readonly declaredManager: PackageManager | null
  readonly needsInstall: boolean
}

export function parsePackageScripts(json: string): ParsedPackageJson {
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
  const withPos = Object.keys(scripts as Record<string, unknown>).map(name => {
    const needle = `"${name}"`
    const at = text.indexOf(needle)
    return { name, pos: at === -1 ? Number.MAX_SAFE_INTEGER : at }
  })
  withPos.sort((a, b) => a.pos - b.pos)
  for (const { name } of withPos) {
    const command = (scripts as Record<string, unknown>)[name]
    if (typeof command === 'string') entries.push({ name, command })
  }
  return { scripts: entries, error: null, declaredManager, needsInstall }
}

export interface InstallSignals {
  readonly needsInstall: boolean
  readonly installStateMissing: boolean
  readonly installedMs: number | null
  readonly manifestMs: number | null
}

export function detectInstallNeed(signals: InstallSignals): InstallNeed {
  if (!signals.needsInstall) return 'none'
  if (signals.installedMs === null) return signals.installStateMissing ? 'missing' : 'none'
  if (signals.manifestMs !== null && signals.manifestMs > signals.installedMs) return 'stale'
  return 'none'
}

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
    return { ms: null, isDirectory: false, absent: code === 'ENOENT' || code === 'ENOTDIR' }
  }
}

interface LockfileState {
  readonly file: string
  readonly manager: PackageManager
  readonly mtimeMs: number
}

async function lockfileStates(repoPath: string): Promise<LockfileState[]> {
  const states: LockfileState[] = []
  for (const [file, manager] of LOCKFILE_PRIORITY) {
    const found = await probe(join(repoPath, file))
    if (found.ms !== null) states.push({ file, manager, mtimeMs: found.ms })
  }
  return states
}

function newest(...values: ReadonlyArray<number | null>): number | null {
  let top: number | null = null
  for (const value of values) if (value !== null && (top === null || value > top)) top = value
  return top
}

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
    installedMs: markerMs ?? (nodeModules.isDirectory ? nodeModules.ms : null),
    manifestMs: newest(
      manifestMs,
      ...lockfiles.filter(s => s.manager === manager).map(s => s.mtimeMs)
    )
  }
}

export async function getPackageScripts(repoPath: string): Promise<PackageScripts> {
  await verifyRepository(repoPath)
  const lockfiles = await lockfileStates(repoPath)
  const present = new Set(lockfiles.map(state => state.file))
  const manifest = await probe(join(repoPath, 'package.json'))
  let json: string
  try {
    json = await readFile(join(repoPath, 'package.json'), 'utf8')
  } catch (err) {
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
  const needsInstall =
    parsed.error === null &&
    (parsed.needsInstall ||
      (await probe(join(repoPath, 'pnpm-workspace.yaml'))).ms !== null)
  const install = needsInstall
    ? detectInstallNeed(
        await installSignals(repoPath, needsInstall, manifest.ms, lockfiles, manager)
      )
    : 'none'
  return { manager, scripts: parsed.scripts, error: parsed.error, install }
}
