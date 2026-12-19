import { randomBytes } from 'crypto'
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'fs/promises'
import { join } from 'path'
import type { GitExecOptions, GitExecResult } from './exec'

export function isGitWriteBlocked(result: GitExecResult): boolean {
  const text = `${result.stderr}\n${result.stdout}`
  return (
    /(permission denied|access is denied)/i.test(text) &&
    /\.git[\\/]/.test(text) &&
    /(unable to create|could not lock|cannot create|cannot open|cannot write|could not write|failed to write)/i.test(
      text
    )
  )
}

function firstLine(s: string): string {
  const line = s.split(/\r?\n/).find(l => l.trim().length > 0)
  return line?.trim() ?? 'unknown error'
}

export class GitWriteBlockedError extends Error {
  public constructor(command: string, original: GitExecResult) {
    const darwin = process.platform === 'darwin'
    super(
      [
        `git ${command} could not write to the repository's .git folder (${firstLine(
          original.stderr || original.stdout
        )}).`,
        darwin
          ? 'macOS is refusing .git writes from this process: Aspen may be running inside a restricted sandbox, the repository may sit in a TCC-protected folder (Desktop, Documents, Downloads) without access, or the volume may be read-only or ACL-restricted. Nothing may be wrong with the repository itself.'
          : 'Windows is blocking .git writes from this process: Aspen was started inside a restricted agent/command sandbox (Low process integrity), so the git processes it launches can read the repository but cannot create files such as .git/index.lock. Nothing is wrong with the repository itself.',
        darwin
          ? 'Fix: start Aspen outside the sandbox, or grant the folder under System Settings ▸ Privacy & Security ▸ Files and Folders; the git broker can also run as a background process: node scripts/git-broker.mjs (the Windows logon-task form stays node scripts/git-broker.mjs --install-task).'
          : 'Fix: start Aspen outside the sandbox (double-click scripts/dev.cmd or run npm run dev from a normal shell), or install the elevated git broker once from a normal shell: node scripts/git-broker.mjs --install-task'
      ].join('\n')
    )
    this.name = 'GitWriteBlockedError'
  }
}

export interface GitBrokerSettings {
  queueDir: string | null
  enabled: boolean
  livenessMs: number
}

const DEFAULT_LIVENESS_MS = 8000
const POLL_MS = 120
const CLAIM_GRACE_MS = 30_000
const DEFAULT_REQUEST_TIMEOUT_MS = 300_000
const DEFAULT_MAX_OUTPUT = 64 * 1024 * 1024

let settings: GitBrokerSettings = {
  queueDir: null,
  enabled: true,
  livenessMs: DEFAULT_LIVENESS_MS
}

export function configureGitBroker(patch: Partial<GitBrokerSettings>): void {
  settings = { ...settings, ...patch }
}

export function gitBrokerQueueDir(): string | null {
  const fromEnv = process.env['ASPEN_BROKER_DIR'] ?? process.env['GITDESK_BROKER_DIR']
  if (fromEnv !== undefined && fromEnv.trim().length > 0) {
    return fromEnv.trim()
  }
  if (!settings.enabled || settings.queueDir === null || settings.queueDir.length === 0) {
    return null
  }
  return settings.queueDir
}

export interface GitBrokerRequest {
  id: string
  kind: 'git'
  args: string[]
  cwd: string
  env?: Record<string, string>
  input?: string
  timeoutMs?: number
  maxOutputBytes?: number
}

export interface GitBrokerResponse {
  id: string
  ok: boolean
  exitCode: number
  stdout: string
  stderr: string
  timedOut?: boolean
  truncatedStdout?: boolean
  truncatedStderr?: boolean
  error?: string
  startedAt?: string
  finishedAt?: string
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

export async function tryRunGitViaBroker(
  command: string,
  args: ReadonlyArray<string>,
  options: GitExecOptions
): Promise<GitExecResult | null> {
  const queue = gitBrokerQueueDir()
  if (queue === null) return null

  const id = `${Date.now().toString(36)}-${randomBytes(6).toString('hex')}`
  const reqFile = join(queue, 'requests', `${id}.json`)
  const runFile = join(queue, 'processing', `${id}.json`)
  const resFile = join(queue, 'responses', `${id}.json`)

  const request: GitBrokerRequest = {
    id,
    kind: 'git',
    args: [...args],
    cwd: options.cwd,
    ...(options.env !== undefined ? { env: { ...options.env } } : {}),
    ...(options.input !== undefined ? { input: options.input } : {}),
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    ...(options.maxOutputBytes !== undefined
      ? { maxOutputBytes: options.maxOutputBytes }
      : {})
  }

  try {
    await mkdir(join(queue, 'requests'), { recursive: true })
    await mkdir(join(queue, 'processing'), { recursive: true })
    await mkdir(join(queue, 'responses'), { recursive: true })
    await writeFile(`${reqFile}.tmp`, JSON.stringify(request), 'utf8')
    await rename(`${reqFile}.tmp`, reqFile)
  } catch {
    return null
  }

  const started = Date.now()
  const requestBudget = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
  let claimed = false

  for (;;) {
    if (await exists(resFile)) {
      let response: GitBrokerResponse
      try {
        response = JSON.parse(await readFile(resFile, 'utf8')) as GitBrokerResponse
      } catch {
        await unlink(resFile).catch(() => undefined)
        return null
      }
      if (response.ok === false) {
        throw new Error(
          `git ${command} could not run in the elevated git broker: ${
            response.error ?? 'unknown broker error'
          }`
        )
      }
      if (response.timedOut === true) {
        throw new Error(
          `git ${command} timed out after ${requestBudget}ms (elevated git broker)`
        )
      }
      if (response.truncatedStdout === true || response.truncatedStderr === true) {
        const maxOut = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT
        throw new Error(`git ${command} output exceeded ${maxOut} bytes`)
      }
      return {
        stdout: response.stdout ?? '',
        stderr: response.stderr ?? '',
        exitCode: response.exitCode
      }
    }

    if (!claimed && (await exists(runFile))) claimed = true

    const elapsed = Date.now() - started
    if (!claimed && elapsed > settings.livenessMs) {
      await unlink(reqFile).catch(() => undefined)
      return null
    }
    if (claimed && elapsed > requestBudget + CLAIM_GRACE_MS) {
      await unlink(runFile).catch(() => undefined)
      return null
    }
    await sleep(POLL_MS)
  }
}
