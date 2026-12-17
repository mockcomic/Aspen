import { describe, expect, it } from 'vitest'
import { parseCliArgs } from '../src/main/cli-parse'

describe('parseCliArgs (github CLI verbs)', () => {
  it('bare invocation focuses the app', () => {
    expect(parseCliArgs([])).toEqual({ kind: 'focus' })
    expect(parseCliArgs(['--unknown'])).toEqual({ kind: 'focus' })
  })

  it('open <path> adds the repository', () => {
    expect(parseCliArgs(['open', 'C:\\repos\\demo'])).toEqual({
      kind: 'open',
      path: 'C:\\repos\\demo'
    })
    expect(parseCliArgs(['open', '  /tmp/x  '])).toEqual({
      kind: 'open',
      path: '/tmp/x'
    })
  })

  it('open without a path falls back to focus', () => {
    expect(parseCliArgs(['open'])).toEqual({ kind: 'focus' })
    expect(parseCliArgs(['open', '   '])).toEqual({ kind: 'focus' })
  })

  it('clone <url> clones without a branch', () => {
    expect(
      parseCliArgs(['clone', 'https://github.com/mockcomic/BetterGitHub.git'])
    ).toEqual({
      kind: 'clone',
      url: 'https://github.com/mockcomic/BetterGitHub.git',
      branch: null
    })
  })

  it('clone -b <branch> <url> and --branch carry the branch', () => {
    expect(parseCliArgs(['clone', '-b', 'feature/x', 'git@x:y/z.git'])).toEqual(
      { kind: 'clone', url: 'git@x:y/z.git', branch: 'feature/x' }
    )
    expect(
      parseCliArgs(['clone', '--branch', 'main', 'https://x/y.git'])
    ).toEqual({ kind: 'clone', url: 'https://x/y.git', branch: 'main' })
  })

  it('clone with a dangling flag or no url falls back to focus', () => {
    expect(parseCliArgs(['clone', '-b'])).toEqual({ kind: 'focus' })
    expect(parseCliArgs(['clone'])).toEqual({ kind: 'focus' })
  })

  it('reads -b after the url, the way git clone is usually typed', () => {
    expect(
      parseCliArgs(['clone', 'https://github.com/o/r.git', '-b', 'feature'])
    ).toEqual({
      kind: 'clone',
      url: 'https://github.com/o/r.git',
      branch: 'feature'
    })
  })
})