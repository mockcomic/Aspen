
export interface CliShimResult {
  readonly dir: string

  readonly pathUpdated: boolean
}

export function shimBatchContent(exePath: string): string {
  return `@echo off\r\nstart "" "${exePath}" %*\r\n`
}

export function shimShContent(exePath: string): string {
  return `#!/bin/sh\nexec "${exePath}" "$@"\n`
}