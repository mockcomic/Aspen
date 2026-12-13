import { describe, expect, it, vi } from 'vitest'
import { store } from '../src/renderer/src/store'

/**
 * Toast lifecycle: toast() appends and schedules dismissToast() after the
 * per-kind lifetime; dismissToast() marks the toast `leaving` (the exit fade
 * plays) and removes it 160ms later. Every removal path — lifetime timer, ×
 * button, action button — goes through the same two-phase dismissToast.
 */
describe('toast lifecycle', () => {
  const drain = (): void => {
    for (const t of store.getSnapshot().toasts) store.dismissToast(t.id)
    vi.advanceTimersByTime(1_000)
  }

  it('marks a dismissed toast leaving, then removes it after the exit fade', () => {
    vi.useFakeTimers()
    drain()
    store.toast('success', 'Fetched 12 of 12.')
    const toast = store.getSnapshot().toasts.at(-1)!

    store.dismissToast(toast.id)
    expect(
      store.getSnapshot().toasts.find(t => t.id === toast.id)?.leaving
    ).toBe(true)

    vi.advanceTimersByTime(159)
    expect(store.getSnapshot().toasts.some(t => t.id === toast.id)).toBe(true)

    vi.advanceTimersByTime(1)
    expect(store.getSnapshot().toasts.some(t => t.id === toast.id)).toBe(false)
    vi.useRealTimers()
  })

  it('ignores a second dismissal while the toast is leaving', () => {
    vi.useFakeTimers()
    drain()
    store.toast('info', 'Copied to clipboard.')
    const toast = store.getSnapshot().toasts.at(-1)!

    store.dismissToast(toast.id)
    store.dismissToast(toast.id)
    vi.advanceTimersByTime(160)
    expect(store.getSnapshot().toasts.some(t => t.id === toast.id)).toBe(false)
    vi.useRealTimers()
  })

  it('expires by kind — 5s info/success, 9s error, 20s with actions — then fades out', () => {
    vi.useFakeTimers()
    drain()
    store.toast('success', 'Settings saved.')
    store.toast('error', 'Push rejected.')
    store.toast('info', 'Update downloaded.', [
      { label: 'Restart now', onClick: () => {} }
    ])
    const [ok, err, acted] = store.getSnapshot().toasts.slice(-3)
    // dismissToast replaces each toast with a new object — the store is
    // immutable — so re-read by id instead of asserting on the captured
    // references, the same lookup tests 1, 2 and 4 use.
    const leavingOf = (id: number): boolean | undefined =>
      store.getSnapshot().toasts.find(t => t.id === id)?.leaving

    vi.advanceTimersByTime(5_000)
    expect(leavingOf(ok.id)).toBe(true)
    expect(leavingOf(err.id)).toBeUndefined()
    expect(leavingOf(acted.id)).toBeUndefined()

    vi.advanceTimersByTime(4_000)
    expect(leavingOf(err.id)).toBe(true)
    expect(leavingOf(acted.id)).toBeUndefined()

    vi.advanceTimersByTime(11_000)
    expect(leavingOf(acted.id)).toBe(true)

    vi.advanceTimersByTime(160)
    expect(store.getSnapshot().toasts.length).toBe(0)
    vi.useRealTimers()
  })

  it('keeps newer toasts when an older one is dismissed', () => {
    vi.useFakeTimers()
    drain()
    store.toast('success', 'First.')
    store.toast('info', 'Second.')
    const [first, second] = store.getSnapshot().toasts.slice(-2)

    store.dismissToast(first.id)
    vi.advanceTimersByTime(160)

    const ids = store.getSnapshot()
      .toasts.filter(t => t.id === first.id || t.id === second.id)
      .map(t => t.id)
    expect(ids).toEqual([second.id])
    vi.useRealTimers()
  })
})