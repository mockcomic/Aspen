import { describe, expect, it } from 'vitest'
import { parseSubmoduleStatus } from '../src/shared/submodule'

describe('parseSubmoduleStatus', () => {
  it('parses flags, shas, paths and describes', () => {
    const stdout = [
      ' abc1234def libs/ok (v1.0)',
      '-fff9999aaa libs/uninit',
      '+bbb8888ccc libs/updated (tags/v2)',
      'Uccc7777ddd libs/conflict'
    ].join('\n')
    const entries = parseSubmoduleStatus(stdout)
    expect(entries).toHaveLength(4)
    expect(entries[0]).toEqual({
      path: 'libs/ok',
      sha: 'abc1234def',
      flag: 'ok',
      describe: 'v1.0'
    })
    expect(entries[1]?.flag).toBe('uninitialized')
    expect(entries[1]?.describe).toBeNull()
    expect(entries[2]?.flag).toBe('updated')
    expect(entries[2]?.describe).toBe('tags/v2')
    expect(entries[3]?.flag).toBe('conflicted')
  })

  it('skips blank and malformed lines', () => {
    const entries = parseSubmoduleStatus('\ngarbage\n\nzzz abc\n')
    expect(entries).toEqual([])
  })

  it('returns nothing for repos without submodules', () => {
    expect(parseSubmoduleStatus('')).toEqual([])
  })

  it('parses CRLF status lines', () => {
    const entries = parseSubmoduleStatus(' abc1234def libs/ok (v1.0)\r\n')
    expect(entries).toEqual([
      { path: 'libs/ok', sha: 'abc1234def', flag: 'ok', describe: 'v1.0' }
    ])
  })

  it('keeps paths that contain spaces and 64-character ids', () => {
    const sha = 'a'.repeat(64)
    const entries = parseSubmoduleStatus(` ${sha} libs/my module (v1.0)`)
    expect(entries).toEqual([
      { path: 'libs/my module', sha, flag: 'ok', describe: 'v1.0' }
    ])
  })
})