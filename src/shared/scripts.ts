
export type PackageManager = 'npm' | 'pnpm' | 'yarn' | 'bun'

/**
 * Why the Scripts desk wants `manager install` run before any script:
 * `missing` — neither `node_modules` nor any install-state marker exists;
 * `stale` — package.json or the detected lockfile is newer than the last
 * install. Both are advisory: the desk tints its Install row and says why,
 * and ▶ keeps typing the script the user asked for either way.
 */
export type InstallNeed = 'none' | 'missing' | 'stale'

export interface PackageScript {
  readonly name: string
  readonly command: string
}

export interface PackageScripts {
  readonly manager: PackageManager
  readonly scripts: ReadonlyArray<PackageScript>
  readonly error: string | null
  readonly install: InstallNeed
}

const SAFE_NAME = /^[A-Za-z0-9_@:.\-\/]+$/

const QUOTABLE_NAME = /^[^"'`$\\%!\r\n]+$/

export function quoteScriptName(name: string): string | null {
  if (SAFE_NAME.test(name)) return name
  if (QUOTABLE_NAME.test(name)) return `"${name}"`
  return null
}

export function scriptCommandLine(
  info: Pick<PackageScripts, 'manager'>,
  name: string
): string | null {
  const quoted = quoteScriptName(name)
  if (quoted === null) return null
  return name.startsWith('-')
    ? `${info.manager} run -- ${quoted}`
    : `${info.manager} run ${quoted}`
}

/**
 * The exact line the desk's Install row types, e.g. `npm install`,
 * `pnpm install`. The manager is one of the four closed names rather than
 * data from the repository, so this line is inert by construction and never
 * passes through {@link quoteScriptName}.
 */
export function installCommandLine(manager: PackageManager): string {
  return `${manager} install`
}
