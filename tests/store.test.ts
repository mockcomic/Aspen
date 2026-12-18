import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  call: vi.fn(),
  onMenuAction: vi.fn(),
  onRepoChanged: vi.fn(),
  onReposChanged: vi.fn(),
  onUpdateState: vi.fn()
}))

vi.mock('../src/renderer/src/api', () => ({
  call: m.call,
  onMenuAction: m.onMenuAction,
  onRepoChanged: m.onRepoChanged,
  onReposChanged: m.onReposChanged,
  onUpdateState: m.onUpdateState
}))

import { AppStore } from '../src/renderer/src/store'

let backing: Map<string, string>

function installDom(): void {
  backing = new Map()
  const storage = {
    getItem: (key: string): string | null => backing.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      backing.set(key, value)
    },
    removeItem: (key: string): void => {
      backing.delete(key)
    }
  }
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true
  })
  const win = {
    localStorage: storage,
    matchMedia: (query: string): { matches: boolean; media: string } => ({
      matches: false,
      media: query
    }),
    addEventListener: (): void => undefined,
    removeEventListener: (): void => undefined
  }
  Object.defineProperty(globalThis, 'window', {
    value: win,
    configurable: true,
    writable: true
  })
  Object.defineProperty(globalThis, 'document', {
    value: { documentElement: { setAttribute: (): void => undefined } },
    configurable: true,
    writable: true
  })
}

function routeCall(routes: Record<string, unknown>): void {
  m.call.mockImplementation((channel: string) =>
    Promise.resolve(channel in routes ? routes[channel] : undefined)
  )
}

function repoFixture(path = '/repo/a'): { path: string; name: string } {
  return { path, name: 'a' }
}

function fileFixture(path: string, extra: Record<string, unknown> = {}): never {
  return { path, kind: 'modified', staged: false, ...extra } as never
}

function statusFixture(files: Array<never> = [], extra: Record<string, unknown> = {}): never {
  return {
    files,
    branch: 'main',
    upstreamGone: false,
    conflictCount: 0,
    oid: 'abc123',
    inProgress: null,
    ...extra
  } as never
}

function accountFixture(id = 'acc1', extra: Record<string, unknown> = {}): never {
  return { id, login: 'octo', provider: 'github', avatarUrl: null, ...extra } as never
}

function deviceChallenge(extra: Record<string, unknown> = {}): never {
  return {
    kind: 'github-device',
    requestId: 'req1',
    userCode: 'UC-1',
    verificationUrl: 'https://github.com/login/device',
    expiresAt: Date.now() + 600_000,
    intervalMs: 5000,
    ...extra
  } as never
}

function patch(store: AppStore, values: Record<string, unknown>): void {
  (store as unknown as { update: (patch: Record<string, unknown>) => void }).update(values)
}

function withRepo(store: AppStore, repo: { path: string; name: string } | null, status?: never): void {
  patch(store, status !== undefined ? { selectedRepo: repo, status } : { selectedRepo: repo })
}

async function flush(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0)
}

function callsFor(channel: string): unknown[][] {
  return m.call.mock.calls.filter(call => call[0] === channel)
}

let store: AppStore

beforeEach(() => {
  vi.useFakeTimers()
  installDom()
  m.call.mockReset()
  m.onMenuAction.mockReset()
  m.onRepoChanged.mockReset()
  m.onReposChanged.mockReset()
  m.onUpdateState.mockReset()
  routeCall({})
  store = new AppStore()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  delete (globalThis as { localStorage?: unknown }).localStorage
  delete (globalThis as { window?: unknown }).window
  delete (globalThis as { document?: unknown }).document
})

describe('toasts', () => {
  it('adds, dedupes and auto-dismisses toasts', async () => {
    store.toast('success', 'hi')
    expect(store.getSnapshot().toasts).toHaveLength(1)
    store.toast('success', 'hi')
    expect(store.getSnapshot().toasts).toHaveLength(1)
    store.toast('error', 'hi')
    expect(store.getSnapshot().toasts).toHaveLength(2)

    await vi.advanceTimersByTimeAsync(5000)
    const snapshot = store.getSnapshot()
    expect(snapshot.toasts.find(t => t.kind === 'success')?.leaving).toBe(true)
    expect(snapshot.toasts.find(t => t.kind === 'error')?.leaving).toBeUndefined()

    await vi.advanceTimersByTimeAsync(160)
    expect(store.getSnapshot().toasts).toHaveLength(1)
    expect(store.getSnapshot().toasts[0]?.kind).toBe('error')

    await vi.advanceTimersByTimeAsync(9000)
    await vi.advanceTimersByTimeAsync(160)
    expect(store.getSnapshot().toasts).toHaveLength(0)
  })

  it('keeps actionable toasts longer and dismisses once', async () => {
    store.toast('info', 'copy', [{ label: 'Undo' } as never])
    expect(store.getSnapshot().toasts).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(19_999)
    expect(store.getSnapshot().toasts[0]?.leaving).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(store.getSnapshot().toasts[0]?.leaving).toBe(true)
    store.dismissToast(store.getSnapshot().toasts[0]?.id ?? -1)
    await vi.advanceTimersByTimeAsync(160)
    expect(store.getSnapshot().toasts).toHaveLength(0)
  })

  it('ignores unknown and already-leaving dismissals', () => {
    store.toast('success', 'hi')
    const id = store.getSnapshot().toasts[0]?.id ?? -1
    store.dismissToast(999_999)
    store.dismissToast(id)
    store.dismissToast(id)
    expect(store.getSnapshot().toasts[0]?.leaving).toBe(true)
  })
})

describe('celebrations and coaching', () => {
  it('records hint flags and celebration pulses', () => {
    store.celebrate('commit')
    expect(store.getSnapshot().hints.firstCommitDone).toBe(true)
    expect(backing.get('aspen.hints.firstCommitDone')).toBe('1')
    expect(store.getSnapshot().celebration?.kind).toBe('commit')
    const firstNonce = store.getSnapshot().celebration?.nonce ?? 0

    store.celebrate('commit')
    expect((store.getSnapshot().celebration?.nonce ?? 0)).toBeGreaterThan(firstNonce)

    store.celebrate('push')
    expect(store.getSnapshot().hints.firstPushDone).toBe(true)
    expect(backing.get('aspen.hints.firstPushDone')).toBe('1')

    store.dismissCoaching()
    expect(store.getSnapshot().hints.coachingDismissed).toBe(true)
    expect(backing.get('aspen.hints.coachingDismissed')).toBe('1')
  })
})

describe('subscribe', () => {
  it('notifies listeners until unsubscribed', () => {
    const seen: number[] = []
    const unsubscribe = store.subscribe(() => {
      seen.push(store.getSnapshot().toasts.length)
    })
    store.toast('success', 'a')
    expect(seen).toEqual([1])
    unsubscribe()
    store.toast('success', 'b')
    expect(seen).toEqual([1])
  })
})

describe('views and log filters', () => {
  it('switches views and syncs the desk filter into the log search', async () => {
    store.setView('history')
    expect(store.getSnapshot().view).toBe('history')
    await flush()
    expect(callsFor('getLog')).toHaveLength(0)

    store.setDeskFilter('q')
    expect(store.getSnapshot().logSearch).toBe('q')

    patch(store, { deskFilter: 'w', logSearch: '' })
    store.setView('outbox')
    expect(store.getSnapshot().logSearch).toBe('w')
    expect(store.getSnapshot().view).toBe('outbox')

    store.showUnpushedCommits()
    expect(store.getSnapshot().view).toBe('outbox')

    store.setView('review')
    expect(store.getSnapshot().view).toBe('review')
  })

  it('loads the log with search, author and view', async () => {
    routeCall({ getLog: [] })
    withRepo(store, repoFixture())
    store.setLogSearch('term')
    await vi.advanceTimersByTimeAsync(250)
    let logCalls = callsFor('getLog')
    expect(logCalls).toHaveLength(1)
    expect(logCalls[0]?.[2]).toMatchObject({
      maxCount: 300,
      skip: 0,
      search: 'term',
      author: '',
      unpushed: 'mark'
    })
    expect(store.getSnapshot().logExhausted).toBe(true)

    patch(store, { view: 'outbox' })
    store.setLogAuthor('me')
    await vi.advanceTimersByTimeAsync(250)
    logCalls = callsFor('getLog')
    expect(logCalls).toHaveLength(2)
    expect(logCalls[1]?.[2]).toMatchObject({ search: 'term', author: 'me', unpushed: 'only' })
  })

  it('surfaces log failures and guards load more', async () => {
    routeCall({ getLog: Promise.reject(new Error('log down')) })
    withRepo(store, repoFixture())
    await store.refreshLog()
    expect(store.getSnapshot().logError).toBe('log down')
    expect(store.getSnapshot().commitsLoading).toBe(false)

    routeCall({ getLog: [] })
    patch(store, { commitsLoading: true })
    await store.loadMoreCommits()
    expect(callsFor('getLog')).toHaveLength(1)

    patch(store, { commitsLoading: false, logExhausted: true })
    await store.loadMoreCommits()
    expect(callsFor('getLog')).toHaveLength(1)

    patch(store, { logExhausted: false, commits: [{ sha: 'a' }] as never })
    routeCall({ getLog: [{ sha: 'b' }] })
    await store.loadMoreCommits()
    const last = callsFor('getLog').at(-1)
    expect(last?.[2]).toMatchObject({ skip: 1 })
    expect(store.getSnapshot().commits).toHaveLength(2)
  })

  it('does nothing without a selected repo', async () => {
    await store.refreshLog()
    store.setLogSearch('x')
    await vi.advanceTimersByTimeAsync(250)
    expect(callsFor('getLog')).toHaveLength(0)
  })
})

describe('stash selection', () => {
  it('loads and clears stash diffs', async () => {
    routeCall({ getStashDiff: 'diff text' })
    withRepo(store, repoFixture())
    store.selectStash(2)
    expect(store.getSnapshot().stashDiffIndex).toBe(2)
    expect(store.getSnapshot().stashDiff).toBe('…')
    await flush()
    expect(store.getSnapshot().stashDiff).toBe('diff text')
    expect(callsFor('getStashDiff')[0]?.slice(1)).toEqual(['/repo/a', 2])

    store.selectStash(null)
    expect(store.getSnapshot().selectedStashIndex).toBeNull()
    expect(store.getSnapshot().stashDiff).toBeNull()
    expect(store.getSnapshot().stashDiffIndex).toBeNull()
  })

  it('reports stash diff errors and ignores repos-less selection', async () => {
    routeCall({ getStashDiff: Promise.reject(new Error('boom')) })
    withRepo(store, repoFixture())
    store.selectStash(1)
    await flush()
    expect(store.getSnapshot().stashDiffError).toBe('boom')

    patch(store, { selectedRepo: null })
    store.selectStash(3)
    expect(store.getSnapshot().selectedStashIndex).toBe(3)
    expect(store.getSnapshot().stashDiffIndex).toBe(1)
  })
})

describe('file checks and drafts', () => {
  it('toggles per-file checks and persists drafts', async () => {
    withRepo(store, repoFixture(), statusFixture([fileFixture('a'), fileFixture('b')]))
    store.toggleCheck('a')
    expect([...(store.getSnapshot().drafts.get('/repo/a')?.checked ?? [])]).toEqual(['a'])
    store.toggleCheck('a')
    expect(store.getSnapshot().drafts.get('/repo/a')?.checked.size).toBe(0)

    store.setAllChecked(true)
    expect([...(store.getSnapshot().drafts.get('/repo/a')?.checked ?? [])].sort()).toEqual(['a', 'b'])
    store.setAllChecked(false)
    expect(store.getSnapshot().drafts.get('/repo/a')?.checked.size).toBe(0)
    store.setAllChecked(true, ['a'])
    expect([...(store.getSnapshot().drafts.get('/repo/a')?.checked ?? [])]).toEqual(['a'])

    await vi.advanceTimersByTimeAsync(500)
    const stored = JSON.parse(backing.get('aspen.draft./repo/a') ?? '{}') as { checked: string[] }
    expect(stored.checked).toEqual(['a'])
  })

  it('ignores checks without a repo or status', () => {
    store.toggleCheck('a')
    expect(store.getSnapshot().drafts.size).toBe(0)
    withRepo(store, repoFixture())
    store.setAllChecked(true)
    expect(store.getSnapshot().drafts.size).toBe(0)
  })
})

describe('staging', () => {
  it('stages and unstages through runGit with a refresh', async () => {
    routeCall({ getStatus: statusFixture([fileFixture('a')]) })
    withRepo(store, repoFixture(), statusFixture([fileFixture('a', { staged: false })]))
    store.toggleStaged('a')
    await flush()
    expect(callsFor('stagePaths')[0]?.slice(1)).toEqual(['/repo/a', ['a']])
    expect(store.getSnapshot().busy).toBeNull()
    expect(store.getSnapshot().status).not.toBeNull()

    patch(store, { status: statusFixture([fileFixture('a', { staged: true })]) })
    store.toggleStaged('a')
    await flush()
    expect(callsFor('unstagePaths').at(-1)?.slice(1)).toEqual(['/repo/a', ['a']])

    await store.stageAll()
    expect(callsFor('stagePaths').at(-1)?.slice(1)).toEqual(['/repo/a', ['a']])
    await store.unstageAll()
    expect(callsFor('unstagePaths').at(-1)?.slice(1)).toEqual(['/repo/a', ['a']])
  })

  it('ignores staging without a repo and toasts failures', async () => {
    store.toggleStaged('a')
    await store.stageAll()
    expect(callsFor('stagePaths')).toHaveLength(0)

    routeCall({ stagePaths: Promise.reject(new Error('boom')) })
    withRepo(store, repoFixture(), statusFixture([fileFixture('a')]))
    store.toggleStaged('a')
    await flush()
    expect(store.getSnapshot().busy).toBeNull()
    expect(store.getSnapshot().toasts.some(t => t.text === 'boom' && t.kind === 'error')).toBe(true)
  })
})

describe('discarding', () => {
  it('confirms a single file discard and expands old paths', async () => {
    routeCall({ getStatus: statusFixture([]) })
    withRepo(
      store,
      repoFixture(),
      statusFixture([fileFixture('a', { oldPath: 'a-old' })])
    )
    store.discardFile('a')
    const confirm = store.getSnapshot().confirm
    expect(confirm?.title).toBe('Discard changes')
    expect(confirm?.message).toBe('Discard changes in "a"? This cannot be undone.')
    confirm?.onConfirm?.()
    await flush()
    expect(store.getSnapshot().confirm).toBeNull()
    expect(callsFor('discardPaths')[0]?.slice(1)).toEqual(['/repo/a', ['a', 'a-old']])
  })

  it('discards all or selected files with and without confirmation', async () => {
    routeCall({ getStatus: statusFixture([]) })
    withRepo(store, repoFixture(), statusFixture([fileFixture('a'), fileFixture('b')]))

    store.discardAllChanges()
    expect(store.getSnapshot().confirm?.title).toBe('Discard all changes')
    expect(store.getSnapshot().confirm?.message).toContain('all 2 files')
    store.getSnapshot().confirm?.onConfirm?.()
    await flush()
    expect(store.getSnapshot().confirm).toBeNull()
    expect(callsFor('discardPaths').at(-1)?.slice(1)).toEqual(['/repo/a', ['a', 'b']])

    patch(store, { settings: { confirmDiscard: false } as never })
    store.discardAllChanges()
    await flush()
    expect(store.getSnapshot().confirm).toBeNull()
    expect(callsFor('discardPaths').at(-1)?.slice(1)).toEqual(['/repo/a', ['a', 'b']])

    withRepo(store, repoFixture(), statusFixture([fileFixture('a'), fileFixture('b')]))
    patch(store, { settings: null })
    store.toggleCheck('a')
    store.discardSelectedChanges()
    expect(store.getSnapshot().confirm?.title).toBe('Discard selected changes')
    store.getSnapshot().confirm?.onConfirm?.()
    await flush()
    expect(callsFor('discardPaths').at(-1)?.slice(1)).toEqual(['/repo/a', ['a']])
    expect(store.getSnapshot().drafts.get('/repo/a')?.checked.size).toBe(0)
  })

  it('does nothing when there is nothing to discard', () => {
    store.discardAllChanges()
    expect(store.getSnapshot().confirm).toBeNull()
    withRepo(store, repoFixture(), statusFixture([]))
    store.discardAllChanges()
    expect(store.getSnapshot().confirm).toBeNull()
    store.discardSelectedChanges()
    expect(store.getSnapshot().confirm).toBeNull()
  })
})

describe('clipboard and repository dialogs', () => {
  it('copies paths and toasts the count', async () => {
    await store.copyPaths(['/x', '/y'])
    expect(callsFor('writeClipboard')[0]?.slice(1)).toEqual(['/x\n/y'])
    expect(store.getSnapshot().toasts[0]?.text).toBe('Copied 2 folder paths to clipboard.')
    await store.copyPaths(['/x'])
    expect(store.getSnapshot().toasts[1]?.text).toBe('Copied 1 folder path to clipboard.')
  })

  it('toasts clipboard failures', async () => {
    routeCall({ writeClipboard: Promise.reject(new Error('nope')) })
    await store.copyPaths(['/x'])
    expect(store.getSnapshot().toasts[0]?.kind).toBe('error')
    expect(store.getSnapshot().toasts[0]?.text).toBe('nope')
  })

  it('opens repo dialogs and refreshes accounts', async () => {
    routeCall({ listAccounts: [accountFixture()] })
    store.setRepoDialog('new')
    await flush()
    expect(store.getSnapshot().repoDialog).toBe('new')
    expect(store.getSnapshot().accounts).toHaveLength(1)

    store.openPublishDialog()
    expect(store.getSnapshot().repoDialog).toBe('new')

    withRepo(store, repoFixture())
    patch(store, { remoteUrl: 'git@github.com:o/r.git' })
    store.openPublishDialog()
    expect(store.getSnapshot().repoDialog).toBe('new')
    expect(store.getSnapshot().toasts[0]?.text).toContain('already has an origin')

    patch(store, { remoteUrl: null })
    store.openPublishDialog()
    expect(store.getSnapshot().repoDialog).toBe('publish')
  })
})

describe('accounts', () => {
  it('signs in with a token and clears the sign-in state', async () => {
    routeCall({ signInWithToken: accountFixture(), listAccounts: [accountFixture()] })
    const result = await store.signInWithToken('github', '  tok  ', ' https://x ')
    expect(result.ok).toBe(true)
    expect(result.message).toBe('Signed in as octo.')
    const signInCall = callsFor('signInWithToken')[0]
    expect(signInCall?.slice(1)).toEqual(['github', '  tok  ', 'https://x'])
    expect(store.getSnapshot().signInError).toBeNull()
  })

  it('surfaces token sign-in failures', async () => {
    routeCall({ signInWithToken: Promise.reject(new Error('bad token')) })
    const result = await store.signInWithToken('github', 'tok')
    expect(result).toEqual({ ok: false, message: 'bad token', account: null })
    expect(store.getSnapshot().signInError).toBe('bad token')
  })

  it('polls browser sign-in until it resolves', async () => {
    routeCall({
      beginSignIn: deviceChallenge(),
      pollSignIn: { status: 'pending' },
      listAccounts: []
    })
    const started = await store.startBrowserSignIn('github')
    expect(started.ok).toBe(true)
    expect(store.getSnapshot().signIn?.kind).toBe('github-device')
    expect(callsFor('openExternal')[0]?.slice(1)).toEqual(['https://github.com/login/device'])

    await vi.advanceTimersByTimeAsync(5000)
    expect(callsFor('pollSignIn')).toHaveLength(1)

    routeCall({
      beginSignIn: deviceChallenge(),
      pollSignIn: { status: 'signed-in', account: accountFixture() },
      listAccounts: [accountFixture()]
    })
    await store.startBrowserSignIn('github')
    await vi.advanceTimersByTimeAsync(5000)
    expect(store.getSnapshot().signIn).toBeNull()
    expect(store.getSnapshot().toasts.some(t => t.text === 'Signed in to octo.')).toBe(true)
  })

  it('records browser sign-in failures and cancels cleanly', async () => {
    routeCall({ beginSignIn: Promise.reject(new Error('no client id')) })
    const started = await store.startBrowserSignIn('gitlab')
    expect(started).toEqual({ ok: false, message: 'no client id' })
    expect(store.getSnapshot().signIn).toBeNull()
    expect(store.getSnapshot().signInError).toBe('no client id')

    routeCall({ beginSignIn: deviceChallenge({ requestId: 'req9' }) })
    await store.startBrowserSignIn('github')
    store.cancelBrowserSignIn()
    expect(store.getSnapshot().signIn).toBeNull()
    expect(callsFor('cancelSignIn')[0]?.slice(1)).toEqual(['req9'])

    routeCall({
      beginSignIn: deviceChallenge(),
      pollSignIn: { status: 'failed', message: 'denied' }
    })
    await store.startBrowserSignIn('github')
    await vi.advanceTimersByTimeAsync(5000)
    expect(store.getSnapshot().signInError).toBe('denied')
  })

  it('syncs and removes accounts', async () => {
    routeCall({ listAccounts: [accountFixture()], syncAccounts: { accounts: [accountFixture('acc2')], signedOut: [] } })
    await store.syncAccounts()
    expect(store.getSnapshot().accounts).toHaveLength(1)
    expect(store.getSnapshot().accounts[0]?.id).toBe('acc2')

    routeCall({ removeAccount: undefined, listAccounts: [] })
    patch(store, { avatars: { acc1: 'http://avatar' } })
    await store.signOut('acc1')
    expect(store.getSnapshot().avatars).toEqual({})
    expect(store.getSnapshot().toasts.some(t => t.text === 'Signed out — the stored token was deleted.')).toBe(true)

    routeCall({ removeAccount: Promise.reject(new Error('gone')) })
    await store.signOut('acc1')
    expect(store.getSnapshot().toasts.some(t => t.text === 'gone' && t.kind === 'error')).toBe(true)
  })
})

describe('clone and busy guards', () => {
  it('refuses to clone while busy', async () => {
    patch(store, { busy: 'stage' })
    await store.clone('https://x', '/base', 'dir')
    expect(callsFor('cloneRepository')).toHaveLength(0)
    expect(store.getSnapshot().toasts[0]?.text).toBe('Wait for the current Git command to finish.')
  })

  it('toasts clone failures and clears busy', async () => {
    routeCall({ cloneRepository: Promise.reject(new Error('bad url')) })
    await store.clone('https://x', '/base', 'dir')
    expect(store.getSnapshot().busy).toBeNull()
    expect(store.getSnapshot().toasts.some(t => t.text === 'bad url' && t.kind === 'error')).toBe(true)
  })
})

describe('file selection', () => {
  it('loads diff, previews and checks for a selected file', async () => {
    routeCall({
      getPreview: { data: 'blob' },
      getDiffChecks: [],
      getPathDiff: 'diff body'
    })
    withRepo(store, repoFixture(), statusFixture([fileFixture('a')]))
    await store.selectFile('a')
    expect(store.getSnapshot().selectedFilePath).toBe('a')
    expect(store.getSnapshot().selectedFileDiff).toBe('diff body')
    expect(callsFor('getPreview')).toHaveLength(2)
    expect(callsFor('getDiffChecks')[0]?.slice(1)).toEqual(['/repo/a', 'a'])
    expect(callsFor('getPathDiff')[0]?.slice(1)).toEqual(['/repo/a', 'a', undefined])
  })

  it('skips previews for conflicted files and ignores repos-less selection', async () => {
    routeCall({ getPathDiff: 'diff' })
    withRepo(store, repoFixture(), statusFixture([fileFixture('c', { kind: 'conflicted' })]))
    await store.selectFile('c')
    expect(callsFor('getPreview')).toHaveLength(0)
    expect(callsFor('getDiffChecks')).toHaveLength(0)
    expect(store.getSnapshot().selectedFilePreview).toBeNull()

    patch(store, { selectedRepo: null })
    await store.selectFile('z')
    expect(store.getSnapshot().selectedFilePath).toBe('c')
  })
})

describe('init', () => {
  it('loads settings, repositories and accounts once', async () => {
    routeCall({
      getSettings: { theme: 'light', notificationsEnabled: false },
      listRepositories: [],
      listAccounts: []
    })
    await store.init()
    expect(store.getSnapshot().initError).toBeNull()
    expect(store.getSnapshot().settings).toMatchObject({ theme: 'light' })
    expect(store.getSnapshot().repositories).toEqual([])
    expect(store.getSnapshot().accounts).toEqual([])

    const calls = m.call.mock.calls.length
    await store.init()
    expect(m.call.mock.calls.length).toBe(calls)
  })

  it('records init failures and retries', async () => {
    routeCall({ getSettings: Promise.reject(new Error('boom')) })
    await store.init()
    expect(store.getSnapshot().initError).toBe('boom')
    expect(store.getSnapshot().toasts.some(t => t.text === 'boom' && t.kind === 'error')).toBe(true)

    routeCall({
      getSettings: { theme: 'light', notificationsEnabled: false },
      listRepositories: [],
      listAccounts: []
    })
    await store.init()
    expect(store.getSnapshot().initError).toBeNull()
  })
})