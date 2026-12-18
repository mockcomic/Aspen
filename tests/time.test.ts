import { describe, expect, it } from 'vitest'
import { relativeTime } from '../src/renderer/src/time'

describe('relativeTime', () => {
  it('does not call a future timestamp just now', () => {
    const future = new Date(Date.now() + 400 * 24 * 60 * 60 * 1000).toISOString()
    expect(relativeTime(future)).not.toBe('just now')
    expect(relativeTime(future)).toMatch(/^in /)
  })

  it('still describes a recent past instant as just now', () => {
    expect(relativeTime(new Date().toISOString())).toBe('just now')
  })
})
