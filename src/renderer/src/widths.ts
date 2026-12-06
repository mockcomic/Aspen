/**
 * Pane width plumbing (GD's resizable panes: _setSidebarWidth & friends).
 * Keys, ranges, persistence and the Ctrl+9/8 adjust step live here so both
 * App and the store can drive the same widths.
 */

export interface WidthRange {
  readonly min: number
  readonly max: number
  readonly def: number
}

export const QUEUE_KEY = 'aspen.layout.queueWidth'
export const TRAY_KEY = 'aspen.layout.trayWidth'
export const TERMINAL_KEY = 'aspen.layout.terminalHeight'

export const QUEUE_RANGE: WidthRange = { min: 220, max: 480, def: 340 }
export const TRAY_RANGE: WidthRange = { min: 220, max: 420, def: 300 }
export const TERMINAL_RANGE: WidthRange = { min: 120, max: 600, def: 260 }

export type ResizablePane = 'queue' | 'tray' | 'terminal'

export const RESIZABLE_STEP = 40

export function rangeFor(pane: ResizablePane): WidthRange {
  return pane === 'queue' ? QUEUE_RANGE : pane === 'tray' ? TRAY_RANGE : TERMINAL_RANGE
}

export function keyFor(pane: ResizablePane): string {
  return pane === 'queue' ? QUEUE_KEY : pane === 'tray' ? TRAY_KEY : TERMINAL_KEY
}

export function readStoredWidth(key: string, range: WidthRange): number | null {
  try {
    const raw = localStorage.getItem(key)
    if (raw === null) return null
    const value = Number(raw)
    if (!Number.isFinite(value)) return null
    return Math.min(range.max, Math.max(range.min, Math.round(value)))
  } catch {
    return null
  }
}

export function writeStoredWidth(key: string, value: number | null): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, String(value))
  } catch {
    // Storage full or unavailable: the pane still resizes for this session.
  }
}

/** Ctrl+9/8: nudge a pane by delta, clamped; null falls back to the default. */
export function adjustWidth(
  current: number | null,
  delta: number,
  range: WidthRange
): number {
  const base = current ?? range.def
  return Math.min(range.max, Math.max(range.min, Math.round(base + delta)))
}