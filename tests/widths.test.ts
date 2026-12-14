import { describe, expect, it } from 'vitest'
import {
  adjustWidth,
  rangeFor,
  QUEUE_RANGE,
  TERMINAL_RANGE,
  type ResizablePane
} from '../src/renderer/src/widths'

describe('adjustWidth (Ctrl+9/8)', () => {
  it('nudges from the default when no width is stored', () => {
    expect(adjustWidth(null, 40, QUEUE_RANGE)).toBe(QUEUE_RANGE.def + 40)
    expect(adjustWidth(null, -40, QUEUE_RANGE)).toBe(QUEUE_RANGE.def - 40)
  })

  it('clamps to the pane range', () => {
    expect(adjustWidth(QUEUE_RANGE.max, 40, QUEUE_RANGE)).toBe(QUEUE_RANGE.max)
    expect(adjustWidth(QUEUE_RANGE.min, -40, QUEUE_RANGE)).toBe(QUEUE_RANGE.min)
    expect(adjustWidth(300, 40, QUEUE_RANGE)).toBe(340)
  })

  it('maps panes to their ranges', () => {
    const panes: ResizablePane[] = ['queue', 'tray', 'terminal']
    expect(rangeFor('queue')).toBe(QUEUE_RANGE)
    expect(rangeFor('terminal')).toBe(TERMINAL_RANGE)
    for (const pane of panes) {
      const range = rangeFor(pane)
      expect(range.min).toBeLessThan(range.def)
      expect(range.def).toBeLessThan(range.max)
    }
  })
})