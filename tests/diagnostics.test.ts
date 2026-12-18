import { existsSync, mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'

const holder = vi.hoisted(() => ({ dir: '' }))
const appOn = vi.hoisted(() => vi.fn())
const showErrorBox = vi.hoisted(() => vi.fn())

vi.mock('electron', () => ({
  app: {
    getPath: () => holder.dir,
    on: appOn,
    getName: () => 'Aspen',
    getVersion: () => '0.0.0-test'
  },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: (s: string) => Buffer.from(s, 'utf8'),
    decryptString: (b: Buffer) => b.toString('utf8')
  },
  dialog: { showErrorBox },
  shell: { openExternal: vi.fn() },
  clipboard: { writeText: vi.fn() },
  ipcMain: { handle: vi.fn() }
}))

type DiagnosticsModule = typeof import('../src/main/diagnostics')

const roots: string[] = []

async function freshDiagnostics(): Promise<DiagnosticsModule> {
  const dir = mkdtempSync(join(tmpdir(), 'aspen-diag-'))
  roots.push(dir)
  holder.dir = dir
  vi.resetModules()
  return await import('../src/main/diagnostics')
}

function logText(dir: string): string {
  return readFileSync(join(dir, 'aspen-crash.log'), 'utf8')
}

afterEach(() => {
  appOn.mockReset()
  showErrorBox.mockReset()
})

afterAll(() => {
  for (const dir of roots) rmSync(dir, { recursive: true, force: true })
})

describe('logDiagnostics', () => {
  it('appends timestamped lines under userData', async () => {
    const diagnostics = await freshDiagnostics()
    expect(diagnostics.logFile()).toBe(join(holder.dir, 'aspen-crash.log'))
    diagnostics.logDiagnostics('first line')
    diagnostics.logDiagnostics('second line')
    const text = logText(holder.dir)
    const lines = text.trimEnd().split('\n')
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatch(/^\[\d{4}-\d{2}-\d{2}T.*Z\] first line$/)
    expect(lines[1]).toMatch(/^\[\d{4}-\d{2}-\d{2}T.*Z\] second line$/)
  })

  it('creates the log directory when it is missing', async () => {
    const diagnostics = await freshDiagnostics()
    const nested = join(tmpdir(), `aspen-diag-nested-${Date.now()}`, 'deep', 'dir')
    holder.dir = nested
    roots.push(join(tmpdir(), `aspen-diag-nested-${Date.now()}`))
    diagnostics.logDiagnostics('nested')
    expect(existsSync(join(nested, 'aspen-crash.log'))).toBe(true)
    rmSync(nested, { recursive: true, force: true })
  })
})

describe('initCrashLogging', () => {
  it('routes crashes, rejections and gone processes into the log', async () => {
    const diagnostics = await freshDiagnostics()
    const onSpy = vi.spyOn(process, 'on')
    const processHandlers: Array<[string, (...args: unknown[]) => void]> = []
    try {
      diagnostics.initCrashLogging()
      for (const call of onSpy.mock.calls) {
        processHandlers.push(call as [string, (...args: unknown[]) => void])
      }
      expect(processHandlers.map(([event]) => event).sort()).toEqual(
        ['uncaughtException', 'unhandledRejection'].sort()
      )
      const appEvents = new Map<string, (...args: unknown[]) => void>()
      for (const call of appOn.mock.calls) {
        appEvents.set(call[0] as string, call[1] as (...args: unknown[]) => void)
      }
      expect(appEvents.has('child-process-gone')).toBe(true)
      expect(appEvents.has('render-process-gone')).toBe(true)
      expect(logText(holder.dir)).toContain('main started')

      const uncaught = processHandlers.find(([event]) => event === 'uncaughtException')?.[1]
      uncaught?.(new Error('boom'))
      let text = logText(holder.dir)
      expect(text).toContain('Aspen ran into a problem: ')
      expect(text).toContain('boom')
      expect(showErrorBox).toHaveBeenCalledWith(
        'Aspen ran into a problem',
        expect.stringContaining('The full report was written to:')
      )

      showErrorBox.mockClear()
      const rejection = processHandlers.find(([event]) => event === 'unhandledRejection')?.[1]
      const circular: Record<string, unknown> = { label: 'c' }
      circular.self = circular
      rejection?.(42)
      rejection?.(circular)
      text = logText(holder.dir)
      expect(text).toContain('unhandledRejection: 42')
      expect(text).toContain('unhandledRejection: [object Object]')
      expect(showErrorBox).not.toHaveBeenCalled()

      appEvents.get('child-process-gone')?.(
        {},
        { type: 'gpu', reason: 'crashed' }
      )
      expect(logText(holder.dir)).toContain('child-process-gone: {"type":"gpu","reason":"crashed"}')

      appEvents.get('render-process-gone')?.(
        {},
        { getURL: () => 'file:///app/index.html' },
        { reason: 'killed' }
      )
      text = logText(holder.dir)
      expect(text).toContain('render-process-gone (url=file:///app/index.html)')
      expect(showErrorBox).toHaveBeenCalledWith(
        'The Aspen window crashed',
        expect.stringContaining('url=file:///app/index.html')
      )
    } finally {
      for (const [event, handler] of processHandlers) {
        process.off(event as 'uncaughtException' | 'unhandledRejection', handler)
      }
      onSpy.mockRestore()
    }
  })
})