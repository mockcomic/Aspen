/**
 * Image diff modes (GD's models/diff/image-diff.ts ImageDiffType enum).
 * Pure constants so tests and the view share one source.
 */

export type ImageDiffMode = 'twoUp' | 'swipe' | 'onion' | 'difference'

export const IMAGE_DIFF_MODES: ReadonlyArray<{
  id: ImageDiffMode
  label: string
}> = [
  { id: 'twoUp', label: 'Two-up' },
  { id: 'swipe', label: 'Swipe' },
  { id: 'onion', label: 'Onion skin' },
  { id: 'difference', label: 'Highlight differences' }
]