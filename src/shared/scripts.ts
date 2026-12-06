
export type PackageManager = 'npm' | 'pnpm' | 'yarn' | 'bun'

export interface PackageScript {
  readonly name: string
  readonly command: string
}

export interface PackageScripts {
  readonly manager: PackageManager
  readonly scripts: ReadonlyArray<PackageScript>
  readonly error: string | null
}

const SAFE_NAME = /^[A-Za-z0-9_@:.\-\/]+$/

const QUOTABLE_NAME = /^[^"'`$\\%!]+$/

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
  return quoted === null ? null : `${info.manager} run ${quoted}`
}
