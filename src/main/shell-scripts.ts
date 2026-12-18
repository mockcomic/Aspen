import { constants as fsConstants } from 'fs'
import { access, stat } from 'fs/promises'
import { join, win32 as pathWin32 } from 'path'
import {
  shellScriptCommandLine,
  shellScriptKindOf,
  shellScriptNote,
  type ShellScript,
  type ShellScripts
} from '../shared/shell-scripts'
import { execGit } from './git/exec'
import { verifyRepository } from './git/sync'
import { chosenTerminalShell, shellDialectOf } from './terminal'
import { findCommand, type CommandRules } from './external-apps'


export function parseLsFiles(stdout: string): string[] {
  const seen = new Set<string>()
  const paths: string[] = []
  for (const record of stdout.split('\u0000')) {
    if (record.length === 0 || seen.has(record)) continue
    seen.add(record)
    paths.push(record)
  }
  return paths
}

export function selectShellScriptCandidates(paths: ReadonlyArray<string>): string[] {
  const scripts = paths.filter(path => shellScriptKindOf(path) !== null)
  return scripts.sort((a, b) => {
    const lowerA = a.toLowerCase()
    const lowerB = b.toLowerCase()
    return lowerA < lowerB ? -1 : lowerA > lowerB ? 1 : 0
  })
}

function scriptRules(): CommandRules {
  return {
    platform:
      process.platform === 'win32' || process.platform === 'darwin'
        ? process.platform
        : 'linux',
    env: process.env,
    isFile: async path => {
      try {
        return (await stat(path)).isFile()
      } catch {
        return false
      }
    },
    isExecutable: async path => {
      try {
        await access(path, fsConstants.X_OK)
        return true
      } catch {
        return false
      }
    }
  }
}

export async function resolveBash(): Promise<string | null> {
  const rules = scriptRules()
  const git = await findCommand('git', [], rules)
  if (git !== null) {
    const gitDir = pathWin32.dirname(git)
    const wrappers = [
      pathWin32.join(gitDir, '..', 'bin', 'bash.exe'),
      pathWin32.join(gitDir, '..', 'usr', 'bin', 'bash.exe')
    ]
    for (const wrapper of wrappers) {
      try {
        if ((await stat(wrapper)).isFile()) return wrapper
      } catch {
      }
    }
  }
  const onPath = await findCommand('bash', [], rules)
  if (onPath !== null && !isWslBash(onPath)) return onPath
  return null
}

function isWslBash(resolved: string): boolean {
  const systemRoot = (
    process.env.SystemRoot ??
    process.env.windir ??
    'C:\\Windows'
  )
    .replace(/\\/g, '/')
    .toLowerCase()
    .replace(/\/+$/, '')
  const normalized = resolved.replace(/\\/g, '/').toLowerCase()
  return normalized.startsWith(`${systemRoot}/system32/`)
}

interface ScriptProbe {
  readonly exists: boolean
  readonly executable: boolean
}

async function probeScript(file: string): Promise<ScriptProbe> {
  try {
    const info = await stat(file)
    if (!info.isFile()) return { exists: false, executable: false }
    let executable = false
    try {
      await access(file, fsConstants.X_OK)
      executable = true
    } catch {
    }
    return { exists: true, executable }
  } catch {
    return { exists: false, executable: false }
  }
}

export async function getShellScripts(repoPath: string): Promise<ShellScripts> {
  await verifyRepository(repoPath)
  const shell = await chosenTerminalShell()
  const dialect = shellDialectOf(shell)
  let candidates: string[]
  try {
    const result = await execGit(
      ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
      { cwd: repoPath, timeoutMs: 30_000 }
    )
    candidates = selectShellScriptCandidates(parseLsFiles(result.stdout))
  } catch (err) {
    return {
      scripts: [],
      error: `Could not list the repository's files (${
        err instanceof Error ? err.message : String(err)
      }).`,
      dialect,
      shellLabel: shell.label
    }
  }
  const bashPath = dialect === 'posix' ? null : await resolveBash()
  const scripts: ShellScript[] = []
  for (const path of candidates) {
    const probe = await probeScript(join(repoPath, ...path.split('/')))
    if (!probe.exists) continue
    const kind = shellScriptKindOf(path)
    if (kind === null) continue
    const input = { dialect, kind, path, executable: probe.executable, bashPath }
    scripts.push({
      path,
      name: path.slice(path.lastIndexOf('/') + 1),
      kind,
      executable: probe.executable,
      command: shellScriptCommandLine(input),
      note: shellScriptNote(input)
    })
  }
  return { scripts, error: null, dialect, shellLabel: shell.label }
}