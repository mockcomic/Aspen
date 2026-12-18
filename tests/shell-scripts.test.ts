import { chmod, mkdir, mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  shellScriptCommandLine,
  shellScriptKindOf,
  shellScriptNote,
  toWindowsPath,
  type ShellScriptCommandLineInput
} from '../src/shared/shell-scripts'
import { shellDialectOf } from '../src/main/terminal'
import {
  getShellScripts,
  parseLsFiles,
  resolveBash,
  selectShellScriptCandidates
} from '../src/main/shell-scripts'

interface FakeGitResult {
  readonly stdout: string
  readonly stderr: string
  readonly exitCode: number
}

const mocks = vi.hoisted(() => ({
  shell: {
    current: {
      file: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
      label: 'Windows PowerShell'
    }
  },
  lsFiles: {
    current: async (): Promise<FakeGitResult> => ({
      stdout: '',
      stderr: '',
      exitCode: 0
    })
  },
  findCommand: {
    current: async (_command: string): Promise<string | null> => null
  }
}))

vi.mock('../src/main/windows', () => ({ getMainWindow: () => null }))
vi.mock('../src/main/git/sync', () => ({
  verifyRepository: vi.fn(async () => {})
}))
vi.mock('../src/main/git/exec', () => ({
  execGit: async (
    _args: readonly string[],
    _options: unknown
  ): Promise<FakeGitResult> => mocks.lsFiles.current()
}))
vi.mock('../src/main/external-apps', async importActual => {
  const actual = (await importActual()) as Record<string, unknown>
  return {
    ...actual,
    findCommand: async (command: string): Promise<string | null> =>
      mocks.findCommand.current(command)
  }
})
vi.mock('../src/main/terminal', async importActual => {
  const actual = (await importActual()) as Record<string, unknown>
  return {
    ...actual,
    chosenTerminalShell: async () => mocks.shell.current
  }
})

function scriptInput(
  overrides: Partial<ShellScriptCommandLineInput> = {}
): ShellScriptCommandLineInput {
  return {
    dialect: 'posix',
    kind: 'sh',
    path: 'scripts/dev.sh',
    executable: false,
    bashPath: null,
    ...overrides
  }
}

describe('shellScriptKindOf — which files are scripts', () => {
  it('names the kind from a case-insensitive extension', () => {
    expect(shellScriptKindOf('scripts/dev.sh')).toBe('sh')
    expect(shellScriptKindOf('Scripts/DEV.BAT')).toBe('bat')
    expect(shellScriptKindOf('a/b.cmd')).toBe('cmd')
  })

  it('refuses anything else, including a leading dot alone', () => {
    expect(shellScriptKindOf('README.md')).toBeNull()
    expect(shellScriptKindOf('build.ps1')).toBeNull()
    expect(shellScriptKindOf('.sh')).toBeNull()
    expect(shellScriptKindOf('dir.sh/x')).toBeNull()
    expect(shellScriptKindOf('noext')).toBeNull()
  })
})

describe('shellScriptCommandLine — one line per dialect', () => {
  it('honors the executable bit on posix: ./path when set, bash path when not', () => {
    expect(
      shellScriptCommandLine(scriptInput({ path: 'scripts/dev.sh', executable: true }))
    ).toBe('./scripts/dev.sh')
    expect(
      shellScriptCommandLine(scriptInput({ path: 'scripts/dev.sh', executable: false }))
    ).toBe('bash scripts/dev.sh')
  })

  it('quotes posix paths only as hard as they need it', () => {
    expect(
      shellScriptCommandLine(scriptInput({ path: 'my script.sh', executable: false }))
    ).toBe("bash 'my script.sh'")
    expect(
      shellScriptCommandLine(scriptInput({ path: "o'brien.sh", executable: true }))
    ).toBe("./'o'\\''brien.sh'")
  })

  it('refuses a batch file on a POSIX machine and a control-char path anywhere', () => {
    expect(shellScriptCommandLine(scriptInput({ kind: 'bat' }))).toBeNull()
    expect(shellScriptCommandLine(scriptInput({ kind: 'cmd' }))).toBeNull()
    expect(
      shellScriptCommandLine(scriptInput({ path: 'bad\npath.sh' }))
    ).toBeNull()
  })

  it('runs batch through the PowerShell call operator', () => {
    expect(
      shellScriptCommandLine(scriptInput({ dialect: 'powershell', kind: 'cmd', path: 'scripts/dev.cmd' }))
    ).toBe("& 'scripts\\dev.cmd'")
    expect(
      shellScriptCommandLine(scriptInput({ dialect: 'powershell', kind: 'bat', path: 'my script.bat' }))
    ).toBe("& 'my script.bat'")
    expect(
      shellScriptCommandLine(scriptInput({ dialect: 'powershell', kind: 'bat', path: "o'brien.bat" }))
    ).toBe("& 'o''brien.bat'")
  })

  it('runs .sh through the resolved bash under PowerShell, or the bare name', () => {
    expect(
      shellScriptCommandLine(
        scriptInput({
          dialect: 'powershell',
          path: 'scripts/dev.sh',
          bashPath: 'C:\\Program Files\\Git\\bin\\bash.exe'
        })
      )
    ).toBe("& 'C:\\Program Files\\Git\\bin\\bash.exe' 'scripts\\dev.sh'")
    expect(
      shellScriptCommandLine(scriptInput({ dialect: 'powershell', path: 'scripts/dev.sh' }))
    ).toBe("bash 'scripts\\dev.sh'")
  })

  it('runs batch as a quoted cmd path and .sh through a quoted bash', () => {
    expect(
      shellScriptCommandLine(scriptInput({ dialect: 'cmd', kind: 'cmd', path: 'scripts/dev.cmd' }))
    ).toBe('"scripts\\dev.cmd"')
    expect(
      shellScriptCommandLine(
        scriptInput({
          dialect: 'cmd',
          path: 'scripts/dev.sh',
          bashPath: 'C:\\Program Files\\Git\\bin\\bash.exe'
        })
      )
    ).toBe('"C:\\Program Files\\Git\\bin\\bash.exe" "scripts\\dev.sh"')
    expect(
      shellScriptCommandLine(scriptInput({ dialect: 'cmd', path: 'scripts/dev.sh' }))
    ).toBe('bash "scripts\\dev.sh"')
  })

  it('refuses cmd quoting a path cmd cannot carry', () => {
    expect(
      shellScriptCommandLine(scriptInput({ dialect: 'cmd', kind: 'bat', path: 'a%PATH%.bat' }))
    ).toBeNull()
    expect(
      shellScriptCommandLine(scriptInput({ dialect: 'cmd', kind: 'bat', path: 'a"b.bat' }))
    ).toBeNull()
  })

  it('ignores bash for batch rows — batch runs in the terminal shell itself', () => {
    expect(
      shellScriptCommandLine(
        scriptInput({ dialect: 'cmd', kind: 'bat', path: 'x.bat', bashPath: 'C:\\a b\\bash.exe' })
      )
    ).toBe('"x.bat"')
  })

  it('converts repo paths to the Windows spelling for Windows dialects', () => {
    expect(toWindowsPath('scripts/dev.sh')).toBe('scripts\\dev.sh')
  })
})

describe('shellScriptNote — the advisory under the row', () => {
  it('says a batch file runs on Windows when the machine is POSIX', () => {
    expect(shellScriptNote(scriptInput({ kind: 'bat' }))).toBe('Batch files run on Windows.')
    expect(shellScriptNote(scriptInput({ kind: 'sh' }))).toBeNull()
  })

  it('says so when Windows has no bash, and stays quiet once one is found', () => {
    const missing = scriptInput({ dialect: 'cmd', path: 'scripts/dev.sh' })
    expect(shellScriptNote(missing)).toMatch(/bash wasn't found/)
    const found = scriptInput({
      dialect: 'powershell',
      path: 'scripts/dev.sh',
      bashPath: 'C:\\Git\\bin\\bash.exe'
    })
    expect(shellScriptNote(found)).toBeNull()
  })
})

describe('parseLsFiles + selectShellScriptCandidates — the scan order', () => {
  it('splits NUL records, drops empties, and dedupes', () => {
    expect(parseLsFiles('a.sh\0b.bat\0')).toEqual(['a.sh', 'b.bat'])
    expect(parseLsFiles('a.sh\0a.sh\0')).toEqual(['a.sh'])
    expect(parseLsFiles('')).toEqual([])
  })

  it('keeps script extensions only, sorted case-insensitively', () => {
    const shown = selectShellScriptCandidates([
      'B.sh',
      'README.md',
      'a/dev.sh',
      'x.cmd',
      'notes.txt'
    ])
    expect(shown).toEqual(['a/dev.sh', 'B.sh', 'x.cmd'])
  })
})

describe('shellDialectOf — the shell the lines are quoted for', () => {
  it('names cmd, powershell, and the POSIX family', () => {
    expect(shellDialectOf({ file: 'C:\\Windows\\System32\\cmd.exe', label: 'Command Prompt' })).toBe('cmd')
    expect(shellDialectOf({ file: 'pwsh.exe', label: 'PowerShell 7' })).toBe('powershell')
    expect(
      shellDialectOf({
        file: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
        label: 'Windows PowerShell'
      })
    ).toBe('powershell')
    expect(shellDialectOf({ file: '/bin/zsh', label: 'zsh' })).toBe('posix')
    expect(
      shellDialectOf({ file: 'C:\\Program Files\\Git\\bin\\bash.exe', label: 'bash' })
    ).toBe('posix')
  })
})

describe('resolveBash — where Windows .sh rows get their interpreter', () => {
  let root: string

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'aspen-shell-bash-'))
  })
  afterAll(async () => {
    await rm(root, { recursive: true, force: true })
  })
  beforeEach(() => {
    mocks.findCommand.current = async () => null
  })

  it('takes bash from PATH when there is no git to derive one from', async () => {
    mocks.findCommand.current = async command =>
      command === 'bash' ? join(root, 'bash.exe') : null
    await writeFile(join(root, 'bash.exe'), 'stub')
    expect(await resolveBash()).toBe(join(root, 'bash.exe'))
  })

  it('prefers the Git installation’s bash over a PATH hit', async () => {
    const gitDir = join(root, 'preferred-git')
    await mkdir(join(gitDir, 'cmd'), { recursive: true })
    await mkdir(join(gitDir, 'bin'), { recursive: true })
    await writeFile(join(gitDir, 'cmd', 'git.exe'), 'stub')
    await writeFile(join(gitDir, 'bin', 'bash.exe'), 'stub')
    await writeFile(join(root, 'other-bash.exe'), 'stub')
    mocks.findCommand.current = async command =>
      command === 'git'
        ? join(gitDir, 'cmd', 'git.exe')
        : command === 'bash'
          ? join(root, 'other-bash.exe')
          : null
    expect(await resolveBash()).toBe(join(gitDir, 'bin', 'bash.exe'))
  })

  it('skips the WSL bash under system32', async () => {
    const systemRoot = process.env.SystemRoot ?? process.env.windir ?? 'C:\\Windows'
    mocks.findCommand.current = async command =>
      command === 'bash' ? join(systemRoot, 'System32', 'bash.exe') : null
    expect(await resolveBash()).toBeNull()
  })

  it('derives the Git installation from git when bash is not on PATH', async () => {
    const gitDir = join(root, 'derived-git')
    await mkdir(join(gitDir, 'cmd'), { recursive: true })
    await mkdir(join(gitDir, 'bin'), { recursive: true })
    await writeFile(join(gitDir, 'cmd', 'git.exe'), 'stub')
    await writeFile(join(gitDir, 'bin', 'bash.exe'), 'stub')
    mocks.findCommand.current = async command =>
      command === 'git' ? join(gitDir, 'cmd', 'git.exe') : null
    expect(await resolveBash()).toBe(join(gitDir, 'bin', 'bash.exe'))
  })

  it('falls through to the usr/bin wrapper', async () => {
    const gitDir = join(root, 'usr-git')
    await mkdir(join(gitDir, 'cmd'), { recursive: true })
    await mkdir(join(gitDir, 'usr', 'bin'), { recursive: true })
    await writeFile(join(gitDir, 'cmd', 'git.exe'), 'stub')
    await writeFile(join(gitDir, 'usr', 'bin', 'bash.exe'), 'stub')
    mocks.findCommand.current = async command =>
      command === 'git' ? join(gitDir, 'cmd', 'git.exe') : null
    expect(await resolveBash()).toBe(join(gitDir, 'usr', 'bin', 'bash.exe'))
  })

  it('answers null when there is no bash and no git to derive one from', async () => {
    expect(await resolveBash()).toBeNull()
  })
})

describe('getShellScripts — the desk listing', () => {
  let root: string

  const listed = 'scripts/dev.sh\0scripts/dev.cmd\0README.md\0notes.txt\0'

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'aspen-shell-scripts-'))
    await mkdir(join(root, 'scripts'), { recursive: true })
    await writeFile(join(root, 'scripts', 'dev.sh'), '#!/bin/sh\necho dev\n')
    await chmod(join(root, 'scripts', 'dev.sh'), 0o755)
    await writeFile(join(root, 'scripts', 'dev.cmd'), '@echo off\n')
    await writeFile(join(root, 'README.md'), 'noise\n')
    await writeFile(join(root, 'notes.txt'), 'noise\n')
  })
  afterAll(async () => {
    await rm(root, { recursive: true, force: true })
  })
  beforeEach(() => {
    mocks.shell.current = {
      file: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
      label: 'Windows PowerShell'
    }
    mocks.lsFiles.current = async () => ({ stdout: listed, stderr: '', exitCode: 0 })
    mocks.findCommand.current = async () => null
  })

  it('lists the scripts, filtered and sorted, quoted for PowerShell', async () => {
    const result = await getShellScripts(root)
    expect(result.error).toBeNull()
    expect(result.dialect).toBe('powershell')
    expect(result.shellLabel).toBe('Windows PowerShell')
    expect(result.scripts.map(s => s.path)).toEqual(['scripts/dev.cmd', 'scripts/dev.sh'])
    const cmd = result.scripts.find(s => s.path === 'scripts/dev.cmd')
    expect(cmd?.command).toBe("& 'scripts\\dev.cmd'")
    expect(cmd?.note).toBeNull()
    const sh = result.scripts.find(s => s.path === 'scripts/dev.sh')
    expect(sh?.command).toBe("bash 'scripts\\dev.sh'")
    expect(sh?.note).toMatch(/bash wasn't found/)
  })

  it('uses the resolved bash when one is found', async () => {
    const bash = join(root, 'found-bash.exe')
    await writeFile(bash, 'stub')
    mocks.findCommand.current = async command =>
      command === 'bash' ? bash : null
    const result = await getShellScripts(root)
    const sh = result.scripts.find(s => s.path === 'scripts/dev.sh')
    expect(sh?.command).toBe(`& '${bash}' 'scripts\\dev.sh'`)
    expect(sh?.note).toBeNull()
  })

  it('quotes for cmd and notes the missing bash', async () => {
    mocks.shell.current = { file: 'C:\\Windows\\System32\\cmd.exe', label: 'Command Prompt' }
    const result = await getShellScripts(root)
    expect(result.dialect).toBe('cmd')
    const cmd = result.scripts.find(s => s.path === 'scripts/dev.cmd')
    expect(cmd?.command).toBe('"scripts\\dev.cmd"')
    const sh = result.scripts.find(s => s.path === 'scripts/dev.sh')
    expect(sh?.command).toBe('bash "scripts\\dev.sh"')
    expect(sh?.note).toMatch(/bash wasn't found/)
  })

  it('runs .sh natively and marks batch Windows-only under a POSIX shell', async () => {
    mocks.shell.current = { file: '/bin/bash', label: 'bash' }
    const result = await getShellScripts(root)
    expect(result.dialect).toBe('posix')
    const sh = result.scripts.find(s => s.path === 'scripts/dev.sh')
    expect(sh?.command).toBe(
      sh?.executable === true ? './scripts/dev.sh' : 'bash scripts/dev.sh'
    )
    expect(sh?.note).toBeNull()
    const cmd = result.scripts.find(s => s.path === 'scripts/dev.cmd')
    expect(cmd?.command).toBeNull()
    expect(cmd?.note).toBe('Batch files run on Windows.')
  })

  it('skips a tracked script that is no longer on disk', async () => {
    mocks.lsFiles.current = async () => ({
      stdout: 'gone.sh\0scripts/dev.cmd\0',
      stderr: '',
      exitCode: 0
    })
    const result = await getShellScripts(root)
    expect(result.scripts.map(s => s.path)).toEqual(['scripts/dev.cmd'])
  })

  it('answers a failed listing with the reason, not a thrown error', async () => {
    mocks.lsFiles.current = async () => {
      throw new Error('git went away')
    }
    const result = await getShellScripts(root)
    expect(result.scripts).toEqual([])
    expect(result.error).toMatch(/Could not list the repository's files \(git went away\)/)
    expect(result.dialect).toBe('powershell')
    expect(result.shellLabel).toBe('Windows PowerShell')
  })
})