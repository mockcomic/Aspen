import { spawn } from 'child_process'
import {
  GitWriteBlockedError,
  isGitWriteBlocked,
  tryRunGitViaBroker
} from './sandbox'

export interface GitExecOptions {
  readonly cwd: string
  readonly timeoutMs?: number
  readonly input?: string
  readonly successExitCodes?: ReadonlySet<number>
  readonly env?: Readonly<Record<string, string>>
  readonly maxOutputBytes?: number
  readonly noDefaults?: boolean
  readonly signal?: AbortSignal
}

export interface GitExecResult {
  readonly stdout: string
  readonly stderr: string
  readonly exitCode: number
}

export class GitExecError extends Error {
  public constructor(
    public readonly command: string,
    public readonly result: GitExecResult
  ) {
    super(
      `git ${command} failed (${describe(result)}): ${firstLine(
        result.stderr || result.stdout
      )}`
    )
    this.name = 'GitExecError'
  }
}

function describe(r: GitExecResult): string {
  return `exit ${r.exitCode}`
}

function firstLine(s: string): string {
  const line = s.split(/\r?\n/).find(l => l.trim().length > 0)
  return line?.trim() ?? 'unknown error'
}

const DEFAULT_MAX_OUTPUT = 64 * 1024 * 1024

export function settleGitResult(
  command: string,
  result: GitExecResult,
  options: GitExecOptions
): GitExecResult {
  const allowed = options.successExitCodes ?? new Set<number>([0])
  if (result.exitCode !== 0 && !allowed.has(result.exitCode)) {
    throw new GitExecError(command, result)
  }
  return result
}

async function runGitDirect(
  command: string,
  finalArgs: ReadonlyArray<string>,
  options: GitExecOptions,
  env: NodeJS.ProcessEnv
): Promise<GitExecResult> {
  return new Promise<GitExecResult>((resolve, reject) => {
    if (options.signal?.aborted === true) {
      reject(new Error(`git ${command} aborted`))
      return
    }

    const child = spawn('git', [...finalArgs], {
      cwd: options.cwd,
      env,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    })

    const chunks: Buffer[] = []
    const errChunks: Buffer[] = []
    let outBytes = 0
    const maxOut = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT
    let killed: string | undefined

    const timer =
      options.timeoutMs !== undefined
        ? setTimeout(() => {
            killed = `timed out after ${options.timeoutMs}ms`
            child.kill()
          }, options.timeoutMs)
        : undefined

    const onAbort =
      options.signal !== undefined
        ? () => {
            killed = 'aborted'
            child.kill()
          }
        : undefined
    if (onAbort !== undefined && options.signal !== undefined) {
      options.signal.addEventListener('abort', onAbort, { once: true })
    }

    child.stdout?.on('data', (d: Buffer) => {
      outBytes += d.length
      if (outBytes > maxOut) {
        killed = `output exceeded ${maxOut} bytes`
        child.kill()
      } else {
        chunks.push(d)
      }
    })
    child.stderr?.on('data', (d: Buffer) => {
      outBytes += d.length
      if (outBytes > maxOut) {
        killed = `output exceeded ${maxOut} bytes`
        child.kill()
      } else {
        errChunks.push(d)
      }
    })
    child.stderr?.on('error', () => undefined)

    if (options.input !== undefined && child.stdin) {
      child.stdin.end(options.input)
    } else {
      child.stdin?.end()
    }

    child.on('error', err => {
      if (timer !== undefined) clearTimeout(timer)
      if (onAbort !== undefined && options.signal !== undefined) {
        options.signal.removeEventListener('abort', onAbort)
      }
      reject(new Error(`Failed to start git (${command}): ${err.message}`))
    })

    child.on('close', code => {
      if (timer !== undefined) clearTimeout(timer)
      if (onAbort !== undefined && options.signal !== undefined) {
        options.signal.removeEventListener('abort', onAbort)
      }
      if (killed !== undefined) {
        reject(new Error(`git ${command} ${killed}`))
        return
      }
      resolve({
        stdout: Buffer.concat(chunks).toString('utf8'),
        stderr: Buffer.concat(errChunks).toString('utf8'),
        exitCode: code ?? -1
      })
    })
  })
}

export async function execGit(
  args: ReadonlyArray<string>,
  options: GitExecOptions
): Promise<GitExecResult> {
  const finalArgs = options.noDefaults
    ? [...args]
    : ['-c', 'core.quotepath=false', ...args]

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GIT_EDITOR: ':'
  }
  delete env.GIT_ASKPASS
  delete env.GIT_EXTERNAL_DIFF
  delete env.GIT_PAGER
  delete env.EDITOR
  if (options.env !== undefined) Object.assign(env, options.env)

  const command = finalArgs.join(' ')

  const result = await runGitDirect(command, finalArgs, options, env)

  try {
    return settleGitResult(command, result, options)
  } catch (err) {
    if (err instanceof GitExecError && isGitWriteBlocked(err.result)) {
      const viaBroker = await tryRunGitViaBroker(command, finalArgs, options)
      if (viaBroker !== null) return settleGitResult(command, viaBroker, options)
      throw new GitWriteBlockedError(command, err.result)
    }
    throw err
  }
}

export function friendlyGitError(err: unknown): string {
  if (err instanceof GitExecError) {
    return err.message
  }
  if (err instanceof Error) {
    return err.message
  }
  return String(err)
}
