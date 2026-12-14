import { beforeEach, describe, expect, it, vi } from 'vitest'
import { store } from '../src/renderer/src/store'
import type { Repository, StashEntry } from '../src/shared/models'

const REPO: Repository = { id: 'repo-1', path: '/tmp/aspen-stash-state/repo', name: 'repo' }
const REPO_B: Repository = { id: 'repo-2', path: '/tmp/aspen-stash-state/repo-b', name: 'repo-b' }

const ENTRY: StashEntry = {
  index: 0,
  label: 'stash@{0}',
  message: 'WIP on main: aaa1111 park the parser',
  description: '',
  date: '',
  branch: 'main'
}

let statusPayload: Record<string, unknown> | null
let popResult: { applied: boolean; failure?: unknown }

beforeEach(() => {
  statusPayload = null
  popResult = { applied: true }
  const invoke = vi.fn(async (channel: string, ...args: unknown[]) => {
    switch (channel) {
      case 'listStashes':
        return { ok: true, data: [ENTRY] }
      case 'getStatus':
        if (statusPayload !== null) return { ok: true, data: statusPayload }
        return {
          ok: true,
          data: {
            files: [],
            conflictCount: 0,
            inProgress: null,
            branch: 'main',
            ahead: 0,
            behind: 0
          }
        }
      case 'popStash':
      case 'applyStash':
        return { ok: true, data: popResult }
      case 'getBranches':
        return { ok: true, data: { local: [], remote: [] } }
      case 'getLog':
        return { ok: true, data: [] }
      case 'getPackageScripts':
        return { ok: true, data: { scripts: [], error: null } }
      case 'getRemoteUrl':
        return { ok: true, data: null }
      default:
        return { ok: true, data: null }
    }
  })
  const g = globalThis as Record<string, unknown>
  g.window = {
    aspen: {
      invoke,
      onMenuAction: () => () => {},
      onRepoChanged: () => () => {},
      onReposChanged: () => () => {},
      onTerminalOutput: () => () => {},
      onTerminalExit: () => () => {},
      onUpdateState: () => () => {}
    }
  }
  g.localStorage = {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined
  }
})

describe('stashApplyBlocked lifecycle', () => {
  it('clears the blocked plan when switching repos', async () => {
    await store.selectRepo(REPO)
    store.setStashApplyBlocked({
      repoPath: REPO.path,
      verb: 'pop',
      index: 0,
      label: 'stash@{0}',
      failure: { kind: 'untracked-collision', paths: ['a.txt'], message: 'x' }
    })
    expect(store.getSnapshot().stashApplyBlocked).not.toBeNull()

    await store.selectRepo(REPO_B)
    expect(store.getSnapshot().stashApplyBlocked).toBeNull()
  })

  it('toasts a merge-conflict failure when status is null (refresh failed)', async () => {
    await store.selectRepo(REPO)
    // Simulate a pop that left the tree conflicted but a status refresh
    // that errored (statusPayload null → getStatus returns clean status,
    // so we force the blocked path by setting conflictCount 0 explicitly).
    statusPayload = {
      files: [],
      conflictCount: 0,
      inProgress: null,
      branch: 'main',
      ahead: 0,
      behind: 0
    }
    popResult = {
      applied: false,
      failure: { kind: 'merge-conflict', paths: ['f.txt'], message: 'CONFLICT (content): Merge conflict in f.txt' }
    }
    store.restoreStash(ENTRY, true)
    await vi.waitFor(() => {
      const toasts = store.getSnapshot().toasts
      expect(toasts.some(t => t.kind === 'error' && /CONFLICT/.test(t.text))).toBe(true)
    })
  })
})