import { describe, expect, it } from 'vitest'
import { isLocalChangesRejection } from '../src/shared/checkout'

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