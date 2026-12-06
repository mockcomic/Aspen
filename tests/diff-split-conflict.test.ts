import { mkdtempSync } from 'fs'
import { writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { beforeAll, describe, expect, it } from 'vitest'
import { execGit } from '../src/main/git/exec'
import { getPathDiff } from '../src/main/git/diff'
import { buildSplitRows, parseDiff } from '../src/renderer/src/diff-parse'


let repo = ''

async function git(args: ReadonlyArray<string>): Promise<string> {
  const r = await execGit(args, {
    cwd: repo,
    timeoutMs: 30_000,
    successExitCodes: new Set([0, 1])
  })
  return (r.stdout + r.stderr).trim()
}

async function writeAndCommit(
  path: string,
  content: string,
  message: string
): Promise<void> {
  await writeFile(join(repo, path), content, 'utf8')
  await execGit(['add', '--', path], { cwd: repo })
  await execGit(['commit', '--quiet', '--no-verify', '-m', message], { cwd: repo })
}

beforeAll(async () => {
  repo = mkdtempSync(join(tmpdir(), 'aspen-conflict-split-'))
  await git(['init', '--quiet', '--initial-branch=main', repo])
  await git(['config', 'user.name', 'Aspen Test'])
  await git(['config', 'user.email', 'test@example.com'])
  await git(['config', 'merge.conflictStyle', 'zdiff3'])

  await writeAndCommit('base.txt', 'one\ntwo\nthree\nfour\n', 'init')
  await git(['checkout', '--quiet', '-b', 'feature'])
  await writeAndCommit('base.txt', 'one\nTWO-changed\nthree\nfive\n', 'feature change')
  await git(['checkout', '--quiet', 'main'])
  await writeAndCommit('base.txt', 'one\nzero\nthree\nfour\nsix\n', 'main change')

  await git(['merge', 'feature'])
  expect(await git(['status', '--short'])).toContain('UU base.txt')
})

const MARKERS = ['<<<<<<<', '|||||||', '=======', '>>>>>>>']

describe('split rows for a real conflicted file', () => {
  it('faces the old lines with the file lines they match, markers alone', async () => {
    const diff = await getPathDiff(repo, 'base.txt')
    expect(diff).toContain('<<<<<<< HEAD')

    const rows = buildSplitRows(parseDiff(diff))
      .filter(r => r.hunk === undefined)
      .map(r => `${r.left?.text ?? ''}\u0000${r.right?.text ?? ''}`)

    for (const row of rows) {
      const [left, right] = row.split('\u0000')
      for (const marker of MARKERS) {
        if (right.startsWith(marker)) expect(left).toBe('')
        if (left.startsWith(marker)) expect(right).toBe('')
      }
    }

    expect(rows).toContain('four\u0000four')
    expect(rows).toContain('six\u0000six')
    expect(rows).toContain('\u0000<<<<<<< HEAD')
  })
})
