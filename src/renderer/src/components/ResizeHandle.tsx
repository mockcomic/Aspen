import type { JSX } from 'react'
import { useEffect, useRef, useState } from 'react'

export interface WidthRange {
  readonly min: number
  readonly max: number
  readonly def: number
}

export function clampWidth(value: number, range: WidthRange): number {
  return Math.min(range.max, Math.max(range.min, Math.round(value)))
}

interface ResizeHandleProps {
  readonly side: 'prev' | 'next'
  readonly range: WidthRange
  readonly label: string
  readonly cssVar: string
  readonly width: number | null
  readonly onCommit: (width: number | null) => void
  readonly direction?: 'horizontal' | 'vertical'

  readonly onActivate?: () => void
}

const KEY_STEP = 8
const KEY_STEP_FAST = 40

export function ResizeHandle({
  side,
  range,
  label,
  cssVar,
  width,
  onCommit,
  direction = 'horizontal',
  onActivate
}: ResizeHandleProps): JSX.Element {
  const ref = useRef<HTMLDivElement | null>(null)
  const [liveWidth, setLiveWidth] = useState<number | null>(null)
  const drag = useRef<{
    pointerId: number
    startCoord: number
    startWidth: number
    lastWidth: number
  } | null>(null)

  const target = (): HTMLElement | null => {
    const el = ref.current
    const sibling = side === 'prev' ? el?.previousElementSibling : el?.nextElementSibling
    return sibling instanceof HTMLElement ? sibling : null
  }

  const apply = (value: number | null): void => {
    const parent = ref.current?.parentElement
    if (!parent) return
    if (value === null) parent.style.removeProperty(cssVar)
    else parent.style.setProperty(cssVar, `${value}px`)
    setLiveWidth(value)
  }

  const currentWidth = (): number => {
    const inline = ref.current?.parentElement?.style.getPropertyValue(cssVar)
    const parsed = inline !== undefined ? Number.parseFloat(inline) : Number.NaN
    if (Number.isFinite(parsed)) return parsed
    const box = target()?.getBoundingClientRect()
    const measured = box === undefined ? undefined : direction === 'vertical' ? box.height : box.width
    return measured ?? width ?? range.def
  }

  // Dragging past the static range is fine; crushing the pane on the other
  // side of the handle is not. The range alone let a 480+420 pair squeeze the
  // main pane to a sliver, and a 600px terminal outgrow a 560px window, so
  // also bound the value by the room the shrinking sibling can actually lose.
  const clampToRoom = (value: number, start: number): number => {
    const el = ref.current
    if (el === null) return clampWidth(value, range)
    const shrink =
      side === 'prev' ? el.nextElementSibling : el.previousElementSibling
    if (!(shrink instanceof HTMLElement)) return clampWidth(value, range)
    const box = shrink.getBoundingClientRect()
    const size = direction === 'vertical' ? box.height : box.width
    const minShrink = direction === 'vertical' ? 160 : 280
    // Whatever the handle takes, the shrinking sibling may only lose down to
    // its floor: start + (its size - floor) is the most this pane may grow.
    const room = start + (size - minShrink)
    return clampWidth(Math.min(value, Math.max(room, range.min)), range)
  }

  useEffect(() => {
    return () => {
      document.body.classList.remove('desk-resizing', 'desk-resizing-row')
    }
  }, [])

  const beginDrag = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    onActivate?.()
    e.currentTarget.setPointerCapture(e.pointerId)
    const start = currentWidth()
    const coord = direction === 'vertical' ? e.clientY : e.clientX
    drag.current = { pointerId: e.pointerId, startCoord: coord, startWidth: start, lastWidth: start }
    document.body.classList.add('desk-resizing')
    if (direction === 'vertical') document.body.classList.add('desk-resizing-row')
  }

  const moveDrag = (e: React.PointerEvent<HTMLDivElement>): void => {
    const d = drag.current
    if (d === null || d.pointerId !== e.pointerId) return
    const now = direction === 'vertical' ? e.clientY : e.clientX
    const delta = now - d.startCoord
    const raw = side === 'prev' ? d.startWidth + delta : d.startWidth - delta
    d.lastWidth = clampToRoom(raw, d.startWidth)
    apply(d.lastWidth)
  }

  const endDrag = (e: React.PointerEvent<HTMLDivElement>): void => {
    const d = drag.current
    if (d === null || d.pointerId !== e.pointerId) return
    drag.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    document.body.classList.remove('desk-resizing', 'desk-resizing-row')
    onCommit(d.lastWidth)
  }

  const keys = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Home') {
      e.preventDefault()
      apply(null)
      onCommit(null)
      return
    }
    const increase = direction === 'vertical' ? e.key === 'ArrowDown' : e.key === 'ArrowRight'
    const decrease = direction === 'vertical' ? e.key === 'ArrowUp' : e.key === 'ArrowLeft'
    if (!increase && !decrease) return
    e.preventDefault()
    const step = (increase ? 1 : -1) * (e.shiftKey ? KEY_STEP_FAST : KEY_STEP)
    const start = currentWidth()
    const raw = side === 'prev' ? start + step : start - step
    const next = clampToRoom(raw, start)
    apply(next)
    onCommit(next)
  }

  const reset = (): void => {
    apply(null)
    onCommit(null)
  }

  const shown = liveWidth ?? width

  return (
    <div
      ref={ref}
      className={`resizer${direction === 'vertical' ? ' resizer-horizontal' : ''}`}
      role="separator"
      aria-orientation={direction === 'vertical' ? 'horizontal' : 'vertical'}
      aria-label={label}
      tabIndex={0}
      {...(shown !== null
        ? {
            'aria-valuenow': shown,
            'aria-valuemin': range.min,
            'aria-valuemax': range.max
          }
        : {})}
      onPointerDown={beginDrag}
      onPointerMove={moveDrag}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={reset}
      onKeyDown={keys}
      title={`${label} — drag to resize, double-click to reset`}
    />
  )
}
