import { describe, expect, it } from 'vitest'
import {
  IMAGE_DIFF_MODES,
  type ImageDiffMode
} from '../src/shared/image-diff'

describe("IMAGE_DIFF_MODES (GD's image-diff types)", () => {
  it('offers two-up, swipe, onion skin and difference', () => {
    const ids: ImageDiffMode[] = IMAGE_DIFF_MODES.map(m => m.id)
    expect(ids).toEqual(['twoUp', 'swipe', 'onion', 'difference'])
  })

  it('labels every mode', () => {
    for (const mode of IMAGE_DIFF_MODES) {
      expect(mode.label.length).toBeGreaterThan(0)
    }
    expect(IMAGE_DIFF_MODES.find(m => m.id === 'difference')?.label).toBe(
      'Highlight differences'
    )
  })
})