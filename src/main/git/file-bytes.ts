import { spawn } from 'child_process'
import { readFile, stat } from 'fs/promises'
import { safeJoin } from './repo-path'

export interface FileBytes {
  readonly byteLength: number
  readonly bytes: Buffer | null
}

const GIT_RAW_TIMEOUT_MS = 60_000

export async function readRepoFileBytes(
  repoPath: string,
  path: string,
  sha: string | undefined,
  sizeLimit: number
): Promise<FileBytes | null> {
  if (sha === undefined) {
    try {
      const file = safeJoin(repoPath, path)
      const info = await stat(file)
      if (!info.isFile()) return null
      if (info.size > sizeLimit) return { byteLength: info.size, bytes: null }
      return { byteLength: info.size, bytes: await readFile(file) }
    } catch {
      return null
    }
  }
  const size = await gitCatFileSize(repoPath, sha, path)
  if (size === null) return null
  if (size > sizeLimit) return { byteLength: size, bytes: null }
  const bytes = await gitCatFileBlob(repoPath, sha, path)
  return bytes === null ? null : { byteLength: size, bytes }
}

function runGitRaw(
  repoPath: string,
  args: ReadonlyArray<string>
): Promise<{ status: number; stdout: Buffer; stderr: Buffer }> {
  return new Promise((resolve, reject) => {
    const child = spawn('git', ['-c', 'core.quotepath=false', ...args], {
      cwd: repoPath,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    const out: Buffer[] = []
    const err: Buffer[] = []
    const timer = setTimeout(() => {
      child.kill()
    }, GIT_RAW_TIMEOUT_MS)
    child.stdout.on('data', (d: Buffer) => out.push(d))
    child.stderr.on('data', (d: Buffer) => err.push(d))
    child.on('error', failure => {
      clearTimeout(timer)
      reject(failure)
    })
    child.on('close', status => {
      clearTimeout(timer)
      resolve({ status: status ?? -1, stdout: Buffer.concat(out), stderr: Buffer.concat(err) })
    })
  })
}

function objectName(sha: string, path: string): string {
  return `${sha}:${path}`
}

async function gitCatFileSize(
  repoPath: string,
  sha: string,
  path: string
): Promise<number | null> {
  try {
    const r = await runGitRaw(repoPath, ['cat-file', '-s', objectName(sha, path)])
    if (r.status !== 0) return null
    const size = Number.parseInt(r.stdout.toString('utf8').trim(), 10)
    return Number.isFinite(size) && size >= 0 ? size : null
  } catch {
    return null
  }
}

async function gitCatFileBlob(
  repoPath: string,
  sha: string,
  path: string
): Promise<Buffer | null> {
  try {
    const r = await runGitRaw(repoPath, ['cat-file', 'blob', objectName(sha, path)])
    return r.status === 0 ? r.stdout : null
  } catch {
    return null
  }
}
