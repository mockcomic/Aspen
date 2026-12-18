
export type PackageManager = 'npm' | 'pnpm' | 'yarn' | 'bun'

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

const QUOTABLE_NAME = /^[^"'`$\\%!\x00-\x1f\x7f]+$/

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

export function installCommandLine(manager: PackageManager): string {
  return `${manager} install`
}
