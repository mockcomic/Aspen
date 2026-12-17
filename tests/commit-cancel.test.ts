import { createServer, type Server } from 'http'
import { spawnSync } from 'child_process'
import { writeFileSync, mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { IpcResult } from '../src/shared/models'

const userData = mkdtempSync(join(tmpdir(), 'aspen-cancel-userdata-'))

vi.mock('electron', () => ({
  app: {
    getPath: (name: string) =>
      name === 'userData' ? userData : join(userData, name.replace(/[^a-z]/gi, '')),
    getName: () => 'Aspen',
    getVersion: () => '0.0.0-e2e',
    quit: () => undefined,
    isPackaged: false
  },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: (s: string) => Buffer.from(s, 'utf8'),
    decryptString: (b: Buffer) => b.toString('utf8')
  },
  ipcMain: { handle: vi.fn() },
  shell: { openExternal: vi.fn() },
  clipboard: { writeText: vi.fn() },
  dialog: {
    showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] }))
  }
}))

vi.mock('../src/main/windows', () => ({
  applyTheme: vi.fn(),
  getMainWindow: () => null,
  isTrustedSender: () => true
}))

import { registerIpc } from '../src/main/ipc'

type Handler = (
  event: { sender: { id: number } },
  ...args: unknown[]
) => Promise<IpcResult<unknown>>
const registered = new Map<string, Handler>()

async function invoke<T>(
  channel: string,
  ...args: unknown[]
): Promise<IpcResult<T>> {
  const handler = registered.get(channel)
  if (handler === undefined) throw new Error(`verb '${channel}' never registered`)
  return (await handler({ sender: { id: 1 } }, ...args)) as IpcResult<T>
}

function errorOf(r: IpcResult<unknown>): string {
  expect(r, `IPC verb unexpectedly succeeded: ${JSON.stringify(r)}`).toMatchObject({
    ok: false
  })
  return (r as { error: string }).error
}

// --- local OpenAI-compatible double ---------------------------------------

let server: Server | null = null
let aiMode: 'quick' | 'hang' = 'quick'
let fetchReached = false

async function waitFor(predicate: () => boolean, timeoutMs = 8000): Promise<void> {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('timed out waiting for condition')
    await new Promise(r => setTimeout(r, 10))
  }
}

// --- git repo with one staged modification ---------------------------------

let reposParent = ''

function makeRepo(): string {
  const dir = mkdtempSync(join(reposParent, 'repo-'))
  const git = (...args: string[]): void => {
    const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8' })
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`)
  }
  git('init', '--quiet', '-b', 'main')
  git('config', 'user.email', 'cancel@test')
  git('config', 'user.name', 'Cancel Test')
  writeFileSync(join(dir, 'a.txt'), 'hello\n')
  git('add', 'a.txt')
  git('commit', '--quiet', '-m', 'base')
  writeFileSync(join(dir, 'a.txt'), 'hello world\n')
  git('add', 'a.txt')
  return dir
}

beforeAll(async () => {
  process.env['GIT_CONFIG_GLOBAL'] = join(tmpdir(), 'aspen-cancel-no-global-config')
  process.env['GIT_CONFIG_SYSTEM'] = join(tmpdir(), 'aspen-cancel-no-system-config')

  server = createServer((req, res) => {
    fetchReached = true
    if (aiMode === 'quick') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                content: '{"title": "Update greeting", "description": "Adds the word world."}'
              }
            }
          ]
        })
      )
      return
    }
    // 'hang': request observed, response withheld until the connection is aborted.
  })
  await new Promise<void>(r => server!.listen(0, '127.0.0.1', r))
  const port = (server!.address() as { port: number }).port

  writeFileSync(
    join(userData, 'aspen-settings.json'),
    JSON.stringify({
      ai: { baseUrl: `http://127.0.0.1:${port}`, model: 'test-model' }
    }),
    'utf8'
  )
  writeFileSync(join(userData, 'ai-api-key.bin'), 'test-key', 'utf8')

  const handleMock = vi.mocked(
    (await import('electron')).ipcMain.handle as unknown as ReturnType<typeof vi.fn>
  )
  registerIpc()
  for (const call of handleMock.mock.calls) {
    registered.set(String(call[0]), call[1] as Handler)
  }
  expect(registered.has('generateCommitMessage')).toBe(true)
  expect(registered.has('cancelGenerateCommitMessage')).toBe(true)

  reposParent = mkdtempSync(join(tmpdir(), 'aspen-cancel-repos-'))
})

afterAll(async () => {
  if (server !== null) {
    server.closeAllConnections()
    await new Promise<void>(r => server!.close(() => r()))
  }
  rmSync(userData, { recursive: true, force: true })
  if (reposParent !== '') rmSync(reposParent, { recursive: true, force: true })
})

describe('commit message generation cancellation', () => {
  it('stops generation when cancel lands before the AI request starts', async () => {
    const repo = makeRepo()
    aiMode = 'quick'
    fetchReached = false

    // Start generation, then cancel in the same tick. The generate handler is
    // suspended at its first await, so the cancel runs while the git
    // status/diff phase is still in flight — before any AbortController is
    // registered for this repo.
    const genPromise = invoke('generateCommitMessage', repo, ['a.txt'])
    const cancelPromise = invoke('cancelGenerateCommitMessage', repo)
    const genResult = await genPromise
    await cancelPromise

    expect(errorOf(genResult)).toBe('cancelled')
  })

  it('stops generation when cancel lands while the AI request is in flight', async () => {
    const repo = makeRepo()
    aiMode = 'hang'
    fetchReached = false

    const genPromise = invoke('generateCommitMessage', repo, ['a.txt'])
    await waitFor(() => fetchReached)
    const cancelPromise = invoke('cancelGenerateCommitMessage', repo)
    const cancelResult = await cancelPromise
    const genResult = await genPromise

    expect(cancelResult).toMatchObject({ ok: true })
    expect(errorOf(genResult)).toBe('cancelled')
  })

  it('stops stash summarization when cancel lands before the AI request starts', async () => {
    const repo = makeRepo()
    const stash = spawnSync('git', ['stash', 'push', '-m', 'wip'], {
      cwd: repo,
      encoding: 'utf8'
    })
    expect(stash.status, `git stash push failed: ${stash.stderr}`).toBe(0)

    aiMode = 'quick'
    fetchReached = false

    const genPromise = invoke('summarizeStash', repo, 0)
    const cancelPromise = invoke('cancelGenerateCommitMessage', repo)
    const genResult = await genPromise
    await cancelPromise

    expect(errorOf(genResult)).toBe('cancelled')
  })
})