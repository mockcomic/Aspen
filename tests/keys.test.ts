import { describe, expect, it } from 'vitest'
import { isPlainEnter } from '../src/renderer/src/keys'

describe('isPlainEnter', () => {
  it('accepts Enter that is not an IME confirmation', () => {
    expect(
      isPlainEnter({ key: 'Enter', keyCode: 13, nativeEvent: { isComposing: false } })
    ).toBe(true)
  })

  it('ignores Enter while an IME composition is open', () => {
    expect(
      isPlainEnter({ key: 'Enter', keyCode: 13, nativeEvent: { isComposing: true } })
    ).toBe(false)
    expect(
      isPlainEnter({ key: 'Enter', keyCode: 229, nativeEvent: { isComposing: false } })
    ).toBe(false)
  })
})
