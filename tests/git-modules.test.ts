import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import type { RepositoryStatus } from '../src/shared/models'

const m = vi.hoisted(() => ({
  execGit: vi.fn(),
  getStatus: vi.fn(),
  getRemoteUrl: vi.fn(),
  coveringAccountForRemote: vi.fn()
}))

vi.mock('../src/main/git/exec', () => ({
  execGit: m.execGit,
  GitExecError: class extends Error {}
}))

vi.mock('../src/main/git/status', () => ({
  getStatus: m.getStatus,
  detectWorkflows: vi.fn(() => ({ merge: false, rebase: false, cherryPick: false, revert: false }))
}))

vi.mock('../src/main/git/sync', () => ({
  getRemoteUrl: m.getRemoteUrl
}))

vi.mock('../src/main/accounts', () => ({
  coveringAccountForRemote: m.coveringAccountForRemote
}))

import { checkLfs, initLfs } from '../src/main/git/lfs'
import { getSubmoduleStatus, updateSubmodules } from '../src/main/git/submodule'
import { activeWorkflow, abortOperation, continueOperation } from '../src/main/git/workflow'
import { webHostLabelFor } from '../src/main/git/web-host'

const roots: string[] = []

function repoDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'aspen-gitmods-'))
  roots.push(dir)
  return dir
}

afterEach(() => {
  m.execGit.mockReset()
  m.getStatus.mockReset()
  m.getRemoteUrl.mockReset()
  m.coveringAccountForRemote.mockReset()
})

afterAll(() => {
  for (const dir of roots) rmSync(dir, { recursive: true, force: true })
})

describe('checkLfs', () => {
  it('reports attributes, installation and version', async () => {
    const dir = repoDir()
    writeFileSync(join(dir, '.gitattributes'), '*.png filter=lfs diff=lfs merge=lfs -text\n', 'utf8')
    m.execGit.mockResolvedValue({ stdout: 'git-lfs/3.5.1\n', stderr: '', exitCode: 0 })
    expect(await checkLfs(dir)).toEqual({
      hasAttributes: true,
      installed: true,
      version: 'git-lfs/3.5.1'
    })
    expect(m.execGit).toHaveBeenCalledWith(['lfs', 'version'], {
      cwd: dir,
      timeoutMs: 10_000
    })
  })

  it('stays quiet without attributes or lfs', async () => {
    const dir = repoDir()
    writeFileSync(join(dir, '.gitattributes'), '*.txt text\n', 'utf8')
    m.execGit.mockRejectedValue(new Error("'lfs' is not a git command"))
    expect(await checkLfs(dir)).toEqual({
      hasAttributes: false,
      installed: false,
      version: null
    })
  })

  it('tolerates a missing .gitattributes and an empty version', async () => {
    const dir = repoDir()
    m.execGit.mockResolvedValue({ stdout: '  \n', stderr: '', exitCode: 0 })
    expect(await checkLfs(dir)).toEqual({
      hasAttributes: false,
      installed: true,
      version: null
    })
  })
})

describe('initLfs', () => {
  it('returns the trimmed combined output', async () => {
    const dir = repoDir()
    m.execGit.mockResolvedValue({ stdout: 'Installing LFS hooks...\n', stderr: 'done', exitCode: 0 })
    expect(await initLfs(dir)).toBe('Installing LFS hooks...\ndone')
    expect(m.execGit).toHaveBeenCalledWith(['lfs', 'install', '--local'], {
      cwd: dir,
      timeoutMs: 30_000
    })
  })
})

describe('getSubmoduleStatus', () => {
  it('parses status output and allows the dirty exit code', async () => {
    const dir = repoDir()
    m.execGit.mockResolvedValue({
      stdout: ' abc1234def libs/ok (v1.0)\n-fff9999aaa libs/uninit\n',
      stderr: '',
      exitCode: 1
    })
    const entries = await getSubmoduleStatus(dir)
    expect(entries.map(e => e.path)).toEqual(['libs/ok', 'libs/uninit'])
    expect(m.execGit).toHaveBeenCalledWith(['submodule', 'status', '--recursive'], {
      cwd: dir,
      timeoutMs: 30_000,
      successExitCodes: new Set([0, 1])
    })
  })

  it('joins stderr only when stdout does not end in a newline', async () => {
    const dir = repoDir()
    m.execGit.mockResolvedValue({ stdout: ' abc1234def libs/ok', stderr: 'warn', exitCode: 0 })
    const entries = await getSubmoduleStatus(dir)
    expect(entries.map(e => e.path)).toEqual(['libs/ok'])
    m.execGit.mockResolvedValue({ stdout: ' abc1234def libs/ok\n', stderr: 'warn', exitCode: 0 })
    const joined = await getSubmoduleStatus(dir)
    expect(joined.map(e => e.path)).toEqual(['libs/ok'])
  })
})

describe('updateSubmodules', () => {
  it('returns the trimmed combined output', async () => {
    const dir = repoDir()
    m.execGit.mockResolvedValue({ stdout: 'a\n', stderr: ' b\n', exitCode: 0 })
    expect(await updateSubmodules(dir)).toBe('a\n b')
    expect(m.execGit).toHaveBeenCalledWith(['submodule', 'update', '--init', '--recursive'], {
      cwd: dir,
      timeoutMs: 300_000
    })
  })
})

function statusWith(conflictCount: number, inProgress: Partial<RepositoryStatus['inProgress']>): RepositoryStatus {
  return {
    conflictCount,
    inProgress: { merge: false, rebase: false, revert: false, cherryPick: false, ...inProgress }
  } as RepositoryStatus
}

describe('continueOperation', () => {
  it('refuses while conflicts remain, singular and plural', async () => {
    const dir = repoDir()
    m.getStatus.mockResolvedValue(statusWith(2, {}))
    await expect(continueOperation(dir, 'merge')).rejects.toThrow(
      'Resolve all 2 conflicted files first.'
    )
    m.getStatus.mockResolvedValue(statusWith(1, {}))
    await expect(continueOperation(dir, 'merge')).rejects.toThrow(
      'Resolve all 1 conflicted file first.'
    )
  })

  it('continues each workflow kind with the right git arguments', async () => {
    const dir = repoDir()
    m.getStatus.mockResolvedValue(statusWith(0, {}))
    m.execGit.mockResolvedValue({ stdout: '', stderr: '', exitCode: 0 })
    await continueOperation(dir, 'merge')
    expect(m.execGit).toHaveBeenLastCalledWith(['merge', '--continue'], {
      cwd: dir,
      timeoutMs: 60_000
    })
    await continueOperation(dir, 'rebase')
    expect(m.execGit).toHaveBeenLastCalledWith(['rebase', '--continue'], {
      cwd: dir,
      timeoutMs: 120_000
    })
    await continueOperation(dir, 'cherryPick')
    expect(m.execGit).toHaveBeenLastCalledWith(['cherry-pick', '--continue', '--no-edit'], {
      cwd: dir,
      timeoutMs: 60_000
    })
    await continueOperation(dir, 'revert')
    expect(m.execGit).toHaveBeenLastCalledWith(['revert', '--continue', '--no-edit'], {
      cwd: dir,
      timeoutMs: 60_000
    })
  })
})

describe('abortOperation', () => {
  it('aborts each workflow kind', async () => {
    const dir = repoDir()
    m.execGit.mockResolvedValue({ stdout: '', stderr: '', exitCode: 0 })
    await abortOperation(dir, 'merge')
    expect(m.execGit).toHaveBeenLastCalledWith(['merge', '--abort'], {
      cwd: dir,
      timeoutMs: 60_000
    })
    await abortOperation(dir, 'rebase')
    expect(m.execGit).toHaveBeenLastCalledWith(['rebase', '--abort'], {
      cwd: dir,
      timeoutMs: 120_000
    })
    await abortOperation(dir, 'cherryPick')
    expect(m.execGit).toHaveBeenLastCalledWith(['cherry-pick', '--abort'], {
      cwd: dir,
      timeoutMs: 60_000
    })
    await abortOperation(dir, 'revert')
    expect(m.execGit).toHaveBeenLastCalledWith(['revert', '--abort'], {
      cwd: dir,
      timeoutMs: 60_000
    })
  })
})

describe('activeWorkflow', () => {
  it('prefers rebase, then merge, revert and cherry-pick', async () => {
    const dir = repoDir()
    m.getStatus.mockResolvedValue(statusWith(0, { rebase: true, merge: true, revert: true, cherryPick: true }))
    expect(await activeWorkflow(dir)).toBe('rebase')
    m.getStatus.mockResolvedValue(statusWith(0, { merge: true, revert: true }))
    expect(await activeWorkflow(dir)).toBe('merge')
    m.getStatus.mockResolvedValue(statusWith(0, { revert: true }))
    expect(await activeWorkflow(dir)).toBe('revert')
    m.getStatus.mockResolvedValue(statusWith(0, { cherryPick: true }))
    expect(await activeWorkflow(dir)).toBe('cherryPick')
    m.getStatus.mockResolvedValue(statusWith(0, {}))
    expect(await activeWorkflow(dir)).toBeNull()
  })
})

describe('webHostLabelFor', () => {
  it('labels known cloud hosts directly', async () => {
    const dir = repoDir()
    m.getRemoteUrl.mockResolvedValue('https://github.com/o/r.git')
    expect(await webHostLabelFor(dir)).toBe('GitHub')
    m.getRemoteUrl.mockResolvedValue('https://www.bitbucket.org/o/r.git')
    expect(await webHostLabelFor(dir)).toBe('Bitbucket')
    m.getRemoteUrl.mockResolvedValue('https://codeberg.org/o/r.git')
    expect(await webHostLabelFor(dir)).toBe('Gitea')
    m.getRemoteUrl.mockResolvedValue('https://gitlab.com/o/r.git')
    expect(await webHostLabelFor(dir)).toBe('GitLab')
  })

  it('falls back to the covering account, then the raw host', async () => {
    const dir = repoDir()
    m.getRemoteUrl.mockResolvedValue('https://git.acme.com/o/r.git')
    m.coveringAccountForRemote.mockResolvedValue({ provider: 'gitlab' })
    expect(await webHostLabelFor(dir)).toBe('GitLab')
    m.coveringAccountForRemote.mockResolvedValue(null)
    expect(await webHostLabelFor(dir)).toBe('git.acme.com')
  })

  it('returns null for unparseable or missing remotes', async () => {
    const dir = repoDir()
    m.getRemoteUrl.mockResolvedValue('not a url')
    expect(await webHostLabelFor(dir)).toBeNull()
    m.getRemoteUrl.mockResolvedValue(null)
    expect(await webHostLabelFor(dir)).toBeNull()
  })
})