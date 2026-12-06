import { readFile, stat } from 'fs/promises'
import { join } from 'path'
import type { PackageScript, PackageScripts, PackageManager } from '../shared/scripts'
import { verifyRepository } from './git/sync'


const LOCKFILE_PRIORITY: ReadonlyArray<readonly [string, PackageManager]> = [
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['package-lock.json', 'npm']
]

export function detectPackageManager(
  presentFiles: ReadonlySet<string>
): PackageManager {
  for (const [file, manager] of LOCKFILE_PRIORITY) {
    if (presentFiles.has(file)) return manager
  }
  return 'npm'
}

export interface ParsedPackageJson {
  readonly scripts: ReadonlyArray<PackageScript>
  readonly error: string | null
}

export function parsePackageScripts(json: string): ParsedPackageJson {
  const text = json.charCodeAt(0) === 0xfeff ? json.slice(1) : json
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch (err) {
    return {
      scripts: [],
      error: `package.json is not valid JSON (${err instanceof Error ? err.message : String(err)}).`
    }
  }
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
    return { scripts: [], error: 'package.json is not a JSON object.' }
  }
  const scripts = (doc as { scripts?: unknown }).scripts
  if (scripts === undefined || scripts === null) {
    return { scripts: [], error: null }
  }
  if (typeof scripts !== 'object' || Array.isArray(scripts)) {
    return { scripts: [], error: 'package.json has no “scripts” object.' }
  }
  const entries: PackageScript[] = []
  const raw = scripts as Record<string, unknown>
  const withPos = Object.keys(raw).map(name => {
    const needle = `"${name}"`
    const at = text.indexOf(needle)
    return { name, pos: at === -1 ? Number.MAX_SAFE_INTEGER : at }
  })
  withPos.sort((a, b) => a.pos - b.pos)
  for (const { name } of withPos) {
    const command = raw[name]
    if (typeof command === 'string') entries.push({ name, command })
  }
  return { scripts: entries, error: null }
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

async function presentLockfiles(repoPath: string): Promise<Set<string>> {
  const present = new Set<string>()
  for (const [file] of LOCKFILE_PRIORITY) {
    if (await exists(join(repoPath, file))) present.add(file)
  }
  return present
}

export async function getPackageScripts(repoPath: string): Promise<PackageScripts> {
  await verifyRepository(repoPath)
  const manager = detectPackageManager(await presentLockfiles(repoPath))
  let json: string
  try {
    json = await readFile(join(repoPath, 'package.json'), 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return { manager, scripts: [], error: null }
    }
    return {
      manager,
      scripts: [],
      error: `Could not read package.json (${err instanceof Error ? err.message : String(err)}).`
    }
  }
  const parsed = parsePackageScripts(json)
  return { manager, scripts: parsed.scripts, error: parsed.error }
}
