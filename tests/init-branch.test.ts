import { describe, expect, it } from 'vitest'
import { sanitizeInitBranch } from '../src/main/git/init'

describe('sanitizeInitBranch', () => {
  it('passes valid branch names through', () => {
    expect(sanitizeInitBranch('main')).toBe('main')
    expect(sanitizeInitBranch('develop')).toBe('develop')
    expect(sanitizeInitBranch('feature/x-1.2')).toBe('feature/x-1.2')
    expect(sanitizeInitBranch('  trunk  ')).toBe('trunk')
  })

  it('falls back to main for empty or invalid values', () => {
    expect(sanitizeInitBranch('')).toBe('main')
    expect(sanitizeInitBranch('   ')).toBe('main')
    expect(sanitizeInitBranch(undefined)).toBe('main')
    expect(sanitizeInitBranch('bad name!')).toBe('main')
    expect(sanitizeInitBranch('-x')).toBe('main')
    expect(sanitizeInitBranch('..')).toBe('main')
  })
})