import { describe, expect, it } from 'vitest'
import { formatBytes } from '../src/renderer/src/format'

describe('formatBytes', () => {
  it('stays in bytes under 1 KB', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(1023)).toBe('1023 B')
  })

  it('keeps going past a terabyte', () => {
    expect(formatBytes(1024)).toBe('1.0 KB')
    expect(formatBytes(1024 ** 4)).toBe('1.0 TB')
    expect(formatBytes(1024 ** 5)).toBe('1.0 PB')
  })

  it('does not invent a unit for a bad size', () => {
    expect(formatBytes(Number.NaN)).toBe('0 B')
    expect(formatBytes(Number.POSITIVE_INFINITY)).toBe('0 B')
    expect(formatBytes(-20)).toBe('0 B')
  })
})
