import { describe, expect, it } from 'vitest'
import {
  checkoutNeedsAsk,
  isLocalChangesRejection
} from '../src/shared/checkout'

describe('checkoutNeedsAsk', () => {
  it('asks before switching when the tree is dirty and the strategy is ask', () => {
    expect(checkoutNeedsAsk('ask', 1)).toBe(true)
    expect(checkoutNeedsAsk('ask', 12)).toBe(true)
  })

  it('stays quiet when there is nothing uncommitted', () => {
    expect(checkoutNeedsAsk('ask', 0)).toBe(false)
  })

  it('defers to the other strategies without asking', () => {
    expect(checkoutNeedsAsk('stash', 3)).toBe(false)
    expect(checkoutNeedsAsk('stash', 0)).toBe(false)
    expect(checkoutNeedsAsk('carry', 3)).toBe(false)
    expect(checkoutNeedsAsk('carry', 0)).toBe(false)
  })
})

describe('isLocalChangesRejection', () => {
  it("recognizes git's overwrite refusals", () => {
    expect(
      isLocalChangesRejection(
        "error: Your local changes to the following files would be overwritten by checkout:\n\tsrc/app.ts"
      )
    ).toBe(true)
    expect(
      isLocalChangesRejection(
        'error: Your local changes to the following files would be overwritten by merge'
      )
    ).toBe(true)
    expect(isLocalChangesRejection('Please commit your changes or stash them before you merge.')).toBe(
      true
    )
  })

  it('ignores unrelated failures', () => {
    expect(isLocalChangesRejection("error: pathspec 'feature/x' did not match any file(s)")).toBe(
      false
    )
    expect(isLocalChangesRejection('fatal: not a git repository')).toBe(false)
    expect(isLocalChangesRejection('')).toBe(false)
    expect(isLocalChangesRejection('No local changes to save')).toBe(false)
  })
})