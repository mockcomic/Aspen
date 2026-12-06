
export const AUTO_FETCH_CHOICES = [0, 1, 5, 15, 30, 60] as const

export type AutoFetchMinutes = (typeof AUTO_FETCH_CHOICES)[number]

export const DEFAULT_AUTO_FETCH_MINUTES: AutoFetchMinutes = 5

export function isAutoFetchMinutes(value: unknown): value is AutoFetchMinutes {
  return (
    typeof value === 'number' &&
    (AUTO_FETCH_CHOICES as ReadonlyArray<number>).includes(value)
  )
}

export function sanitizeAutoFetchMinutes(value: unknown): AutoFetchMinutes {
  return isAutoFetchMinutes(value) ? value : DEFAULT_AUTO_FETCH_MINUTES
}

export function autoFetchDelayMs(value: unknown): number | null {
  if (!isAutoFetchMinutes(value) || value === 0) return null
  return value * 60_000
}

export type AutoFetchSkipReason =
  | 'off'
  | 'no-repo'
  | 'no-origin'
  | 'busy'
  | 'in-flight'

export interface AutoFetchGuard {
  readonly autoFetchMinutes: unknown
  readonly repoPath: string | null
  readonly remoteUrl: string | null
  readonly busy: string | null
  readonly inFlightPath: string | null
}

export function autoFetchSkipReason(
  guard: AutoFetchGuard
): AutoFetchSkipReason | null {
  if (autoFetchDelayMs(guard.autoFetchMinutes) === null) return 'off'
  if (guard.repoPath === null) return 'no-repo'
  if (guard.remoteUrl === null) return 'no-origin'
  if (guard.busy !== null) return 'busy'
  if (guard.inFlightPath === guard.repoPath) return 'in-flight'
  return null
}
