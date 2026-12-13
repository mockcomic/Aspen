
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