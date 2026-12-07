/**
 * Builds the `github` command shims (GD's static/github.bat|sh).
 * Pure — unit-tested.
 */

export interface CliShimResult {
  readonly dir: string
  /** Whether the user PATH was updated (Windows only; false elsewhere). */
  readonly pathUpdated: boolean
}

/** Windows shim: launch the app exe with the CLI arguments. */
export function shimBatchContent(exePath: string): string {
  return `@echo off\r\nstart "" "${exePath}" %*\r\n`
}

/** POSIX shim: exec the app with the CLI arguments. */
export function shimShContent(exePath: string): string {
  return `#!/bin/sh\nexec "${exePath}" "$@"\n`
}