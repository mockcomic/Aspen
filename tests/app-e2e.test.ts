import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

import electronPath from 'electron'

const PORT = 9333

interface Probe {
  title: string
  hasAspen: boolean
  platform: string | null
  rootChildren: number
  storeView: string | null
  bodyLength: number
}

const PROBE_EXPRESSION = `(() => {
  const root = document.querySelector('#root')
  const aspen = window.aspen
  const store = window.__aspenStore
  return JSON.stringify({
    title: document.title,
    hasAspen: typeof aspen === 'object' && aspen !== null,
    platform: aspen && typeof aspen.platform === 'string' ? aspen.platform : null,
    rootChildren: root ? root.children.length : -1,
    storeView: store && typeof store.getSnapshot === 'function' ? store.getSnapshot().view : null,
    bodyLength: document.body ? document.body.innerText.length : 0
  })
})()`

async function waitForCdpTarget(port: number, timeoutMs: number): Promise<string> {
  const deadline = Date.now() + timeoutMs
  let last: string[] = []
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json`)
      const list = (await response.json()) as Array<{
        type: string
        url?: string
        title?: string
        webSocketDebuggerUrl?: string
      }>
      last = list.map(entry => `${entry.type} ${entry.url ?? ''} ${entry.title ?? ''}`)
      const page = list.find(entry =>
        entry.type === 'page' && /index\.html|aspen/i.test(`${entry.url ?? ''} ${entry.title ?? ''}`)
      )
      if (page?.webSocketDebuggerUrl !== undefined) return page.webSocketDebuggerUrl
    } catch {
    }
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  throw new Error(`no CDP page target within ${timeoutMs}ms; saw: ${JSON.stringify(last)}`)
}

function evaluate(wsUrl: string, expression: string): Promise<Probe> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl)
    const timer = setTimeout(() => {
      ws.close()
      reject(new Error('evaluate timeout'))
    }, 20_000)
    ws.addEventListener('open', () => {
      ws.send(
        JSON.stringify({
          id: 1,
          method: 'Runtime.evaluate',
          params: { expression, returnByValue: true, awaitPromise: true }
        })
      )
    })
    ws.addEventListener('message', event => {
      const msg = JSON.parse(
        typeof event.data === 'string'
          ? event.data
          : Buffer.from(event.data as unknown as ArrayBuffer).toString()
      ) as {
        id: number
        error?: unknown
        result?: { result?: { value?: string }; exceptionDetails?: unknown }
      }
      if (msg.id !== 1) return
      clearTimeout(timer)
      ws.close()
      if (msg.error !== undefined) {
        reject(new Error(JSON.stringify(msg.error)))
        return
      }
      if (msg.result?.exceptionDetails !== undefined) {
        reject(new Error(JSON.stringify(msg.result.exceptionDetails).slice(0, 400)))
        return
      }
      const value = msg.result?.result?.value
      try {
        resolve(JSON.parse(String(value)) as Probe)
      } catch {
        reject(new Error(`probe did not return JSON: ${String(value).slice(0, 200)}`))
      }
    })
    ws.addEventListener('error', event => {
      clearTimeout(timer)
      reject(new Error(`ws error: ${String((event as ErrorEvent).message ?? 'unknown')}`))
    })
  })
}

describe('app e2e over CDP', () => {
  let child: ReturnType<typeof spawn> | null = null
  let userDataDir: string | null = null

  afterAll(() => {
    if (child !== null && child.pid !== undefined) {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    }
    if (userDataDir !== null) {
      rmSync(userDataDir, { recursive: true, force: true, maxRetries: 12, retryDelay: 500 })
    }
  })

  it(
    'boots the packaged renderer with the preload bridge and store',
    async () => {
      userDataDir = mkdtempSync(join(process.cwd(), '.userdata-e2e-'))
      const env = { ...process.env }
      delete env.ELECTRON_RUN_AS_NODE
      delete env.electron_run_as_node
      delete env.ELECTRON_EXEC_PATH
      delete env.electron_exec_path
      env.ASPEN_PROFILE = userDataDir
      env.ASPEN_CDP_PORT = String(PORT)
      env.NO_SANDBOX = '1'
      child = spawn(String(electronPath), [process.cwd(), '--no-sandbox'], {
        stdio: 'ignore',
        env
      })

      const wsUrl = await waitForCdpTarget(PORT, 60_000)

      let probe: Probe | null = null
      const deadline = Date.now() + 30_000
      while (Date.now() < deadline) {
        try {
          probe = await evaluate(wsUrl, PROBE_EXPRESSION)
          if (probe.rootChildren > 0) break
        } catch {
        }
        await new Promise(resolve => setTimeout(resolve, 500))
      }

      expect(probe).not.toBeNull()
      expect(probe?.rootChildren).toBeGreaterThan(0)
      expect(probe?.hasAspen).toBe(true)
      expect(probe?.platform).toBe(process.platform)
      expect(probe?.storeView).toBe('review')
      expect(probe?.bodyLength).toBeGreaterThan(0)
    },
    120_000
  )
})