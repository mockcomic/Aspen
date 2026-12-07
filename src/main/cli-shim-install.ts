import { spawnSync } from 'child_process'
import { app } from 'electron'
import { mkdirSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { CliShimResult } from '../shared/cli-shim'
import { shimBatchContent, shimShContent } from '../shared/cli-shim'

/**
 * The `github` command shims (GD's static/github.bat|sh + Install/Uninstall
 * Windows CLI). Written into <userData>/bin; on Windows the folder is also
 * appended to the user PATH so `github open <path>` works from any shell.
 */

export function shimDir(): string {
  return join(app.getPath('userData'), 'bin')
}

function escapePsSingleQuoted(value: string): string {
  return value.replace(/'/g, "''")
}

function runPowerShell(script: string): boolean {
  try {
    const r = spawnSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { stdio: 'ignore', timeout: 10_000, windowsHide: true }
    )
    return r.status === 0
  } catch {
    return false
  }
}

export function installCliShim(): CliShimResult {
  const dir = shimDir()
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'github.bat'), shimBatchContent(process.execPath), 'utf8')
  writeFileSync(join(dir, 'github'), shimShContent(process.execPath), 'utf8')
  let pathUpdated = false
  if (process.platform === 'win32') {
    const d = escapePsSingleQuoted(dir)
    pathUpdated = runPowerShell(
      `$d='${d}'; $p=[Environment]::GetEnvironmentVariable('Path','User'); ` +
        'if ($null -eq $p) { $p="" }; ' +
        '$parts=@($p -split ";" | Where-Object { $_ -and ($_ -ne $d) }); ' +
        'if ($parts -notcontains $d) { $parts += $d }; ' +
        "[Environment]::SetEnvironmentVariable('Path', ($parts -join ';'), 'User')"
    )
  }
  return { dir, pathUpdated }
}

export function uninstallCliShim(): CliShimResult {
  const dir = shimDir()
  for (const name of ['github.bat', 'github']) {
    try {
      rmSync(join(dir, name), { force: true })
    } catch {
      // Already gone.
    }
  }
  let pathUpdated = false
  if (process.platform === 'win32') {
    const d = escapePsSingleQuoted(dir)
    pathUpdated = runPowerShell(
      `$d='${d}'; $p=[Environment]::GetEnvironmentVariable('Path','User'); ` +
        'if ($null -eq $p) { $p="" }; ' +
        '$parts=@($p -split ";" | Where-Object { $_ -and ($_ -ne $d) }); ' +
        "[Environment]::SetEnvironmentVariable('Path', ($parts -join ';'), 'User')"
    )
  }
  return { dir, pathUpdated }
}