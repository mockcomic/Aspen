import { describe, expect, it } from 'vitest'
import {
  branchStartLabel,
  commitChoiceVisible,
  newBranchStartPoint
} from '../src/renderer/src/new-branch'

describe('new branch start point', () => {
  it('keeps a commit chosen as the base', () => {
    const sha = '0123456789abcdef0123456789abcdef01234567'
    expect(newBranchStartPoint(sha, 'main')).toBe(sha)
  })

  it('starts at HEAD when the base is the current branch or a detached label', () => {
    expect(newBranchStartPoint('main', 'main')).toBeUndefined()
    expect(newBranchStartPoint('HEAD', 'main')).toBeUndefined()
    expect(newBranchStartPoint('(detached)', undefined)).toBeUndefined()
  })

  it('uses another branch when that is the selection', () => {
    expect(newBranchStartPoint('origin/feature/login', 'main')).toBe(
      'origin/feature/login'
    )
  })

  it('labels a detached checkout as HEAD', () => {
    expect(branchStartLabel('(detached)')).toBe('HEAD')
    expect(branchStartLabel('')).toBe('HEAD')
    expect(branchStartLabel('main')).toBe('main')
  })

  it('keeps the commit row when the filter is the commit id', () => {
    const sha = 'abcdef1234567890'
    expect(commitChoiceVisible(sha, '')).toBe(true)
    expect(commitChoiceVisible(sha, 'abcdef')).toBe(true)
    expect(commitChoiceVisible(sha, 'commit')).toBe(true)
    expect(commitChoiceVisible(sha, 'nope')).toBe(false)
  })
})
