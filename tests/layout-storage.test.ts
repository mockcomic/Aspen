import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  QUEUE_RANGE,
  TERMINAL_KEY,
  TRAY_RANGE,
  keyFor,
  readStoredWidth,
  writeStoredWidth
} from '../src/renderer/src/widths'
import { relativeTime } from '../src/renderer/src/time'

const NOW = 1_760_000_000_000

function isoAgo(ms: number): string {
  return new Date(NOW - ms).toISOString()
}

function isoAhead(ms: number): string {
  return new Date(NOW + ms).toISOString()
}

let backing: Map<string, string>

function installStorage(throwing = false): void {
  backing = new Map()
  const storage = {
    getItem: (key: string): string | null => {
      if (throwing) throw new Error('denied')
      return backing.get(key) ?? null
    },
    setItem: (key: string, value: string): void => {
      if (throwing) throw new Error('denied')
      backing.set(key, value)
    },
    removeItem: (key: string): void => {
      if (throwing) throw new Error('denied')
      backing.delete(key)
    }
  }
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true
  })
}

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(NOW)
  installStorage()
})

afterEach(() => {
  vi.restoreAllMocks()
  delete (globalThis as { localStorage?: unknown }).localStorage
})

describe('relativeTime top-up', () => {
  it('labels future moments', () => {
    expect(relativeTime(isoAhead(30_000))).toBe('in a moment')
    expect(relativeTime(isoAhead(90_000))).toBe('in 1 minute')
    expect(relativeTime(isoAhead(5 * 60_000))).toBe('in 5 minutes')
    expect(relativeTime(isoAhead(2 * 3_600_000))).toBe('in 2 hours')
    expect(relativeTime(isoAhead(3 * 86_400_000))).toBe('in 3 days')
    expect(relativeTime(isoAhead(45 * 86_400_000))).toBe('in 1 month')
    expect(relativeTime(isoAhead(2 * 365 * 86_400_000))).toBe('in 2 years')
  })

  it('labels past moments with pluralization', () => {
    expect(relativeTime(isoAgo(30_000))).toBe('just now')
    expect(relativeTime(isoAgo(90_000))).toBe('1 minute ago')
    expect(relativeTime(isoAgo(120_000))).toBe('2 minutes ago')
    expect(relativeTime(isoAgo(2 * 3_600_000))).toBe('2 hours ago')
    expect(relativeTime(isoAgo(25 * 3_600_000))).toBe('1 day ago')
    expect(relativeTime(isoAgo(2 * 86_400_000))).toBe('2 days ago')
    expect(relativeTime(isoAgo(45 * 86_400_000))).toBe('1 month ago')
    expect(relativeTime(isoAgo(400 * 86_400_000))).toBe('1 year ago')
    expect(relativeTime(isoAgo(800 * 86_400_000))).toBe('2 years ago')
  })

  it('returns empty for unparseable dates', () => {
    expect(relativeTime('not a date')).toBe('')
    expect(relativeTime('')).toBe('')
  })
})

describe('stored widths', () => {
  it('maps panes to keys and ranges', () => {
    expect(keyFor('queue')).toBe('aspen.layout.queueWidth')
    expect(keyFor('tray')).toBe('aspen.layout.trayWidth')
    expect(keyFor('terminal')).toBe(TERMINAL_KEY)
    expect(QUEUE_RANGE).toEqual({ min: 220, max: 480, def: 340 })
    expect(TRAY_RANGE).toEqual({ min: 220, max: 420, def: 300 })
  })

  it('reads stored widths with clamping and rounding', () => {
    expect(readStoredWidth('aspen.layout.queueWidth', QUEUE_RANGE)).toBeNull()
    backing.set('k', '340')
    expect(readStoredWidth('k', QUEUE_RANGE)).toBe(340)
    backing.set('k', '10')
    expect(readStoredWidth('k', QUEUE_RANGE)).toBe(QUEUE_RANGE.min)
    backing.set('k', '9999')
    expect(readStoredWidth('k', QUEUE_RANGE)).toBe(QUEUE_RANGE.max)
    backing.set('k', '340.6')
    expect(readStoredWidth('k', QUEUE_RANGE)).toBe(341)
    backing.set('k', 'wide')
    expect(readStoredWidth('k', QUEUE_RANGE)).toBeNull()
  })

  it('writes and removes stored widths', () => {
    writeStoredWidth('k', 300)
    expect(backing.get('k')).toBe('300')
    writeStoredWidth('k', null)
    expect(backing.has('k')).toBe(false)
  })

  it('survives a denied localStorage', () => {
    installStorage(true)
    expect(readStoredWidth('k', QUEUE_RANGE)).toBeNull()
    expect(() => writeStoredWidth('k', 300)).not.toThrow()
    expect(() => writeStoredWidth('k', null)).not.toThrow()
  })
})