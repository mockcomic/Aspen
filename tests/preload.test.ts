import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MENU_ACTION_CHANNEL,
  REPO_CHANGED_CHANNEL,
  REPOS_CHANGED_CHANNEL,
  TERMINAL_EXIT_CHANNEL,
  TERMINAL_OUTPUT_CHANNEL,
  UPDATE_STATE_CHANNEL
} from '../src/shared/ipc'

const m = vi.hoisted(() => ({
  expose: vi.fn(),
  invoke: vi.fn(),
  on: vi.fn(),
  removeListener: vi.fn()
}))

vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: m.expose },
  ipcRenderer: {
    invoke: m.invoke,
    on: m.on,
    removeListener: m.removeListener
  }
}))

import '../src/preload/index'

interface ExposedApi {
  platform: string
  invoke(channel: string, ...args: unknown[]): Promise<unknown>
  onMenuAction(cb: (action: string) => void): () => void
  onRepoChanged(cb: (repoPath: string) => void): () => void
  onReposChanged(cb: (outcome: unknown) => void): () => void
  onTerminalOutput(cb: (id: string, data: string) => void): () => void
  onTerminalExit(cb: (id: string, exitCode: number) => void): () => void
  onUpdateState(cb: (state: unknown) => void): () => void
}

function api(): ExposedApi {
  expect(exposedApi).toBeDefined()
  return exposedApi as ExposedApi
}

const exposedApi: unknown = m.expose.mock.calls[0]?.[1]
const exposedChannel: unknown = m.expose.mock.calls[0]?.[0]

function listenerFor(channel: string): (...args: unknown[]) => void {
  const call = m.on.mock.calls.find(entry => entry[0] === channel)
  expect(call).toBeDefined()
  return call?.[1] as (...args: unknown[]) => void
}

beforeEach(() => {
  m.invoke.mockReset()
  m.on.mockReset()
  m.removeListener.mockReset()
})

describe('exposed bridge', () => {
  it('publishes the aspen api with the platform', () => {
    expect(exposedChannel).toBe('aspen')
    expect(api().platform).toBe(process.platform)
  })

  it('forwards invoke calls to ipcRenderer', async () => {
    m.invoke.mockResolvedValue({ ok: true, data: 7 })
    const result = await api().invoke('getStatus', '/repo')
    expect(m.invoke).toHaveBeenCalledWith('getStatus', '/repo')
    expect(result).toEqual({ ok: true, data: 7 })
  })
})

describe('subscriptions', () => {
  it('bridges menu actions and unsubscribes cleanly', () => {
    const actions: string[] = []
    const unsub = api().onMenuAction(action => actions.push(action))
    listenerFor(MENU_ACTION_CHANNEL)({}, 'commit')
    expect(actions).toEqual(['commit'])
    unsub()
    expect(m.removeListener).toHaveBeenCalledWith(MENU_ACTION_CHANNEL, listenerFor(MENU_ACTION_CHANNEL))
  })

  it('bridges repo-changed paths', () => {
    const paths: string[] = []
    api().onRepoChanged(p => paths.push(p))
    listenerFor(REPO_CHANGED_CHANNEL)({}, '/repo/a')
    expect(paths).toEqual(['/repo/a'])
  })

  it('bridges scan outcomes', () => {
    const outcomes: unknown[] = []
    api().onReposChanged(o => outcomes.push(o))
    listenerFor(REPOS_CHANGED_CHANNEL)({}, { added: [], removed: [] })
    expect(outcomes).toEqual([{ added: [], removed: [] }])
  })

  it('bridges terminal output and exit', () => {
    const chunks: Array<[string, string]> = []
    const exits: Array<[string, number]> = []
    api().onTerminalOutput((id, data) => chunks.push([id, data]))
    api().onTerminalExit((id, code) => exits.push([id, code]))
    listenerFor(TERMINAL_OUTPUT_CHANNEL)({}, 't1', 'hello')
    listenerFor(TERMINAL_EXIT_CHANNEL)({}, 't1', 3)
    expect(chunks).toEqual([['t1', 'hello']])
    expect(exits).toEqual([['t1', 3]])
  })

  it('bridges update states', () => {
    const states: unknown[] = []
    api().onUpdateState(s => states.push(s))
    listenerFor(UPDATE_STATE_CHANNEL)({}, { phase: 'checking' })
    expect(states).toEqual([{ phase: 'checking' }])
  })
})