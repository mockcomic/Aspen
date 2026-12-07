import { app, dialog } from 'electron'
import { appendFileSync, mkdirSync } from 'fs'
import { dirname } from 'path'
import { join } from 'path'


export function logDiagnostics(message: string): void {
  try {
    const file = logFile()
    mkdirSync(dirname(file), { recursive: true })
    appendFileSync(file, `[${new Date().toISOString()}] ${message}\n`, 'utf8')
  } catch {
  }
}

export function logFile(): string {
  return join(app.getPath('userData'), 'aspen-crash.log')
}

function describe(value: unknown): string {
  if (value instanceof Error) {
    return value.stack ?? `${value.name}: ${value.message}`
  }
  if (typeof value === 'object' && value !== null) {
    try {
      return JSON.stringify(value)
    } catch {
      return String(value)
    }
  }
  return String(value)
}

function reportCrash(title: string, detail: string): void {
  logDiagnostics(`${title}: ${detail}`)
  try {
    dialog.showErrorBox(
      title,
      `${detail.slice(0, 1500)}\n\nThe full report was written to:\n${logFile()}\n\nAttach that file when reporting the issue.`
    )
  } catch {
    // The dialog can fail during shutdown; the log still has the report.
  }
}

export function initCrashLogging(): void {
  process.on('uncaughtException', err => {
    reportCrash('Aspen ran into a problem', describe(err))
  })
  process.on('unhandledRejection', reason => {
    logDiagnostics(`unhandledRejection: ${describe(reason)}`)
  })
  app.on('child-process-gone', (_event, details) => {
    logDiagnostics(`child-process-gone: ${describe(details)}`)
  })
  app.on('render-process-gone', (_event, webContents, details) => {
    reportCrash(
      'The Aspen window crashed',
      `render-process-gone (url=${webContents.getURL()}): ${describe(details)}`
    )
  })
  logDiagnostics(
    `main started (electron=${process.versions.electron}, chrome=${process.versions.chrome}, node=${process.versions.node})`
  )
}
