import { beforeEach, describe, expect, it, vi } from 'vitest'
import { store } from '../src/renderer/src/store'
import type { Repository, StashEntry } from '../src/shared/models'

/**
 * Stash desk diff flow: selecting a stash loads its patch into the pane
 * behind the '…' loading sentinel, a late response for a stash the user
 * already left is discarded, a failed load surfaces as an error keyed to
 * the entry, and a selection that moves under a refresh drops the cache.
 */

const REPO: Repository = {
  id: 'repo-1',
  path: '/tmp/aspen-stash-diff/repo',
  name: 'repo'
}

const ENTRIES: StashEntry[] = [
  {
    index: 0,
    label: 'stash@{0}',
    message: 'WIP on main: aaa1111 park the parser',
    description: '',
    date: '',
    branch: 'main'
  },
  {
    index: 1,
    label: 'stash@{1}',
    message: 'WIP on main: bbb2222 second entry',
    description: '',
    date: '',
    branch: 'main'
  }
]

const DIFFS: Record<number, string> = {
  0: 'diff --git a/a.ts b/a.ts\n@@ -1 +1 @@\n-old\n+zero-patch\n',
  1: 'diff --git a/b.ts b/b.ts\n@@ -1 +1 @@\n-old\n+one-patch\n'
}

let stashes: StashEntry[]
/** Per-index patch text, or an Error to make that channel fail. */
let diffs: Map<number, string | Error>
/** When non-null, the getStashDiff channel for index 0 waits on it. */
let slowZero: Promise<void> | null

beforeEach(() => {
  stashes = ENTRIES
  diffs = new Map([
    [0, DIFFS[0]],
    [1, DIFFS[1]]
  ])
  slowZero = null
  const invoke = vi.fn(async (channel: string, ...args: unknown[]) => {
    switch (channel) {
      case 'listStashes':
        return { ok: true, data: stashes }
      case 'getStashDiff': {
        const index = args[1] as number
        if (index === 0 && slowZero !== null) await slowZero
        const value = diffs.get(index)
        if (value === undefined) return { ok: false, error: 'bad stash index' }
        if (value instanceof Error) return { ok: false, error: value.message }
        return { ok: true, data: value }
      }
      case 'getStatus':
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
      case 'getBranches':
        return { ok: true, data: { local: [], remote: [] } }
      case 'getLog':
        return { ok: true, data: [] }
      case 'getPackageScripts':
        return { ok: true, data: { scripts: [], error: null } }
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

describe('stash desk diff', () => {
  it('loads the selected stash patch behind a loading sentinel', async () => {
    await store.selectRepo(REPO)
    store.selectStash(0)
    const immediate = store.getSnapshot()
    expect(immediate.selectedStashIndex).toBe(0)
    expect(immediate.stashDiffIndex).toBe(0)
    expect(immediate.stashDiff).toBe('…')

    await vi.waitFor(() => {
      const settled = store.getSnapshot()
      expect(settled.stashDiff).toBe(DIFFS[0])
      expect(settled.stashDiffError).toBeNull()
      expect(settled.stashDiffIndex).toBe(0)
    })
  })

  it('discards a late response for a stash the user already left', async () => {
    await store.selectRepo(REPO)
    const gate: { release?: () => void } = {}
    slowZero = new Promise<void>(resolve => {
      gate.release = resolve
    })
    store.selectStash(0)
    store.selectStash(1)
    await vi.waitFor(() => {
      expect(store.getSnapshot().stashDiff).toBe(DIFFS[1])
    })
    gate.release?.()
    slowZero = null
    // Let the gated response land; its guard must reject it.
    await new Promise(resolve => setTimeout(resolve, 0))
    const settled = store.getSnapshot()
    expect(settled.selectedStashIndex).toBe(1)
    expect(settled.stashDiffIndex).toBe(1)
    expect(settled.stashDiff).toBe(DIFFS[1])
  })

  it('surfaces a failed load as an error keyed to the entry', async () => {
    await store.selectRepo(REPO)
    diffs.set(0, new Error('This stash has no readable changes.'))
    store.selectStash(0)
    await vi.waitFor(() => {
      const settled = store.getSnapshot()
      expect(settled.stashDiffError).toBe('This stash has no readable changes.')
      expect(settled.stashDiff).toBeNull()
      expect(settled.stashDiffIndex).toBe(0)
    })
  })

  it('drops the cached diff when the selection moves', async () => {
    await store.selectRepo(REPO)
    store.selectStash(1)
    await vi.waitFor(() => {
      expect(store.getSnapshot().stashDiff).toBe(DIFFS[1])
    })
    // The list shifts under us (stash 1 popped elsewhere): the selection
    // falls back to stash 0, so the diff cached for index 1 is dead.
    stashes = [ENTRIES[0]]
    await store.refreshStashes()
    const settled = store.getSnapshot()
    expect(settled.selectedStashIndex).toBe(0)
    expect(settled.stashDiff).toBeNull()
    expect(settled.stashDiffError).toBeNull()
    expect(settled.stashDiffIndex).toBeNull()
  })
})