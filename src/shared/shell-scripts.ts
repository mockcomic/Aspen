
export type ShellScriptKind = 'sh' | 'bat' | 'cmd'

export type TerminalShellDialect = 'cmd' | 'powershell' | 'posix'

export interface ShellScript {
  readonly path: string
  readonly name: string
  readonly kind: ShellScriptKind
  readonly executable: boolean
  readonly command: string | null
  readonly note: string | null
}

export interface ShellScripts {
  readonly scripts: ReadonlyArray<ShellScript>
  readonly error: string | null
  readonly dialect: TerminalShellDialect
  readonly shellLabel: string
}

const EXTENSION_KIND: Readonly<Record<string, ShellScriptKind>> = {
  '.sh': 'sh',
  '.bat': 'bat',
  '.cmd': 'cmd'
}

export function shellScriptKindOf(path: string): ShellScriptKind | null {
  const dot = path.lastIndexOf('.')
  if (dot <= 0) return null
  return EXTENSION_KIND[path.slice(dot).toLowerCase()] ?? null
}

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/

const POSIX_SAFE = /^[A-Za-z0-9_@:.,\-/]+$/

function posixQuote(path: string): string | null {
  if (CONTROL_CHARS.test(path)) return null
  if (POSIX_SAFE.test(path)) return path
  return `'${path.replace(/'/g, `'\\''`)}'`
}

function powershellQuote(path: string): string {
  return `'${path.replace(/'/g, "''")}'`
}

function cmdQuote(path: string): string | null {
  if (CONTROL_CHARS.test(path)) return null
  if (path.includes('"') || path.includes('%')) return null
  return `"${path}"`
}

export function toWindowsPath(path: string): string {
  return path.replace(/\//g, '\\')
}

export interface ShellScriptCommandLineInput {
  readonly dialect: TerminalShellDialect
  readonly kind: ShellScriptKind
  readonly path: string
  readonly executable: boolean
  readonly bashPath: string | null
}

export function shellScriptCommandLine(
  input: ShellScriptCommandLineInput
): string | null {
  const { dialect, kind, path, executable, bashPath } = input
  if (dialect === 'posix') {
    if (kind !== 'sh') return null
    const quoted = posixQuote(path)
    if (quoted === null) return null
    return executable ? `./${quoted}` : `bash ${quoted}`
  }
  const win = toWindowsPath(path)
  if (dialect === 'powershell') {
    if (kind === 'sh') {
      return bashPath !== null
        ? `& ${powershellQuote(bashPath)} ${powershellQuote(win)}`
        : `bash ${powershellQuote(win)}`
    }
    return `& ${powershellQuote(win)}`
  }
  if (kind === 'sh') {
    return bashPath !== null
      ? `${cmdQuote(bashPath)} ${cmdQuote(win)}`
      : `bash ${cmdQuote(win)}`
  }
  return cmdQuote(win)
}

export function shellScriptNote(input: ShellScriptCommandLineInput): string | null {
  const { dialect, kind, bashPath } = input
  if (dialect === 'posix' && kind !== 'sh') {
    return 'Batch files run on Windows.'
  }
  if (kind === 'sh' && dialect !== 'posix' && bashPath === null) {
    return "bash wasn't found — ▶ still tries it; install Git for Windows or put bash on PATH."
  }
  return null
}