import type { JSX, ReactNode } from 'react'
import { useEffect, useId, useLayoutEffect, useRef } from 'react'
import { contextMenuIsOpen } from './ContextMenu'

function focusableWithin(root: HTMLElement): HTMLElement[] {
  const nodes = root.querySelectorAll<HTMLElement>(
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]'
  )
  return Array.from(nodes).filter(el => el.getClientRects().length > 0)
}

const overlayStack: HTMLElement[] = []

function syncInert(): void {
  const root = document.querySelector<HTMLElement>('.app') ?? document.body
  if (overlayStack.length === 0) {
    for (const c of Array.from(root.children)) (c as HTMLElement).removeAttribute('inert')
    return
  }
  for (const child of Array.from(root.children)) {
    const el = child as HTMLElement
    const holdsDialog = overlayStack.includes(el) || overlayStack.some(o => el.contains(o))
    if (holdsDialog || el.classList.contains('toasts')) el.removeAttribute('inert')
    else el.setAttribute('inert', '')
  }
}

function topOverlay(): HTMLElement | undefined {
  return overlayStack[overlayStack.length - 1]
}

export function InfoTip({ text }: { text: string }): JSX.Element {
  const id = useId()
  return (
    <span className="info-tip">
      <button
        type="button"
        className="info-dot"
        aria-label="More information"
        aria-describedby={id}
        onClick={e => e.preventDefault()}
      >
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
          <circle cx="8" cy="8" r="6.75" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="8" cy="4.8" r="1.05" fill="currentColor" />
          <rect x="7.25" y="7.2" width="1.5" height="4.4" rx="0.75" fill="currentColor" />
        </svg>
      </button>
      <span role="tooltip" id={id} className="tip-bubble">
        {text}
      </span>
    </span>
  )
}

export function Dialog({
  title,
  children,
  footer,
  onClose,
  width = 480,
  maxWidth,
  bodyClass
}: {
  title: string
  children: ReactNode
  footer?: ReactNode
  onClose: () => void
  width?: number
  maxWidth?: number
  bodyClass?: string
}): JSX.Element {
  const overlayRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const openerRef = useRef<HTMLElement | null | undefined>(undefined)
  if (openerRef.current === undefined)
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !contextMenuIsOpen() && topOverlay() === overlayRef.current) {
        onClose()
      }
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [onClose])

  useLayoutEffect(() => {
    const overlay = overlayRef.current
    const panel = panelRef.current
    if (overlay === null || panel === null) return

    overlayStack.push(overlay)
    syncInert()

    if (!panel.contains(document.activeElement)) {
      const body = panel.querySelector<HTMLElement>('.dialog-body')
      const list =
        (body !== null && focusableWithin(body)[0]) || focusableWithin(panel)[0]
      if (list !== undefined) list.focus()
      else panel.focus()
    }

    const claim = (e: FocusEvent): void => {
      const t = e.target
      if (t === document.body || !(t instanceof HTMLElement)) return
      if (t.closest('.dialog-overlay') !== null) return
      openerRef.current = t
    }
    document.addEventListener('focusin', claim)

    const contain = (e: KeyboardEvent): void => {
      if (e.key !== 'Tab' || topOverlay() !== overlay) return
      const stops = focusableWithin(panel)
      if (stops.length === 0) {
        e.preventDefault()
        panel.focus()
        return
      }
      const first = stops[0]
      const last = stops[stops.length - 1]
      const active = document.activeElement
      const outside = !panel.contains(active)
      if (e.shiftKey && (outside || active === first)) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && (outside || active === last)) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', contain)

    return () => {
      document.removeEventListener('keydown', contain)
      document.removeEventListener('focusin', claim)
      const at = overlayStack.lastIndexOf(overlay)
      if (at >= 0) overlayStack.splice(at, 1)
      syncInert()
      const held = panel.contains(document.activeElement) || document.activeElement === document.body
      const back = openerRef.current
      if (held && back && back.isConnected && !overlay.contains(back)) back.focus()
    }
  }, [])

  return (
    <div
      className="dialog-overlay"
      ref={overlayRef}
      onMouseDown={e => e.target === e.currentTarget && onClose()}
    >
      <div
        className="dialog"
        ref={panelRef}
        tabIndex={-1}
        style={{
          width,
          ...(maxWidth !== undefined ? { maxWidth: `min(92vw, ${maxWidth}px)` } : {})
        }}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="dialog-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className={bodyClass !== undefined ? `dialog-body ${bodyClass}` : 'dialog-body'}>
          {children}
        </div>
        {footer !== undefined && <div className="dialog-foot">{footer}</div>}
      </div>
    </div>
  )
}

export function Field({
  label,
  children,
  hint,
  tip
}: {
  label: string
  children: ReactNode
  hint?: string
  tip?: string
}): JSX.Element {
  return (
    <label className="field">
      <span className="field-label">
        {label}
        {tip !== undefined && <InfoTip text={tip} />}
      </span>
      {children}
      {hint !== undefined && <span className="field-hint">{hint}</span>}
    </label>
  )
}
