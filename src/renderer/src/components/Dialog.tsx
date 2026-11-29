import type { JSX, ReactNode } from 'react'
import { useEffect, useId, useLayoutEffect, useRef } from 'react'
import { contextMenuIsOpen } from './ContextMenu'

/** Everything the keyboard can stop on, in DOM order, that is actually drawn. */
function focusableWithin(root: HTMLElement): HTMLElement[] {
  const nodes = root.querySelectorAll<HTMLElement>(
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]'
  )
  return Array.from(nodes).filter(el => el.getClientRects().length > 0)
}

/**
 * Every dialog currently on screen. The desk's `inert` flags are recomputed
 * from this whole set rather than added and removed per dialog, so a dialog
 * that hands off to another (the repository manager opening Clone) neither
 * leaves the desk locked after the last one closes nor makes the new dialog's
 * own ancestor inert while it is up.
 */
const openOverlays = new Set<HTMLElement>()

/**
 * Everything behind an open dialog drops out of both the pointer and the tab
 * order — the modal claim `aria-modal` makes is otherwise only decoration.
 * The toast layer is the one exception: it is how the app answers "did that
 * work?" for the very action the dialog just took, and an inert subtree is
 * hidden from assistive tech, so the layer has to stay live.
 */
function syncInert(): void {
  const root = document.querySelector<HTMLElement>('.app') ?? document.body
  // No dialog is up: the desk is free again. This test has to come first, or
  // an empty set lets every child fall through to the inert branch and the
  // whole window stays dead after the last close.
  if (openOverlays.size === 0) {
    for (const c of Array.from(root.children)) (c as HTMLElement).removeAttribute('inert')
    return
  }
  for (const child of Array.from(root.children)) {
    const el = child as HTMLElement
    const holdsDialog =
      openOverlays.has(el) || Array.from(openOverlays).some(o => el.contains(o))
    if (holdsDialog || el.classList.contains('toasts')) el.removeAttribute('inert')
    else el.setAttribute('inert', '')
  }
}

/**
 * The deeper-detail tooltip: the visible hint under a field carries what
 * the setting needs; the dot carries the full story (registration steps,
 * scopes, privacy notes) on hover or keyboard focus. Text-only by design —
 * a link inside would die the moment the pointer leaves the dot.
 */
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
  /** Raises the .dialog cap for wide surfaces (documented variant). */
  maxWidth?: number
  /** Replaces the body's scroll/padding (the preferences two-pane). */
  bodyClass?: string
}): JSX.Element {
  const overlayRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  // A first guess at where the keyboard was before this dialog took it —
  // usually the verb that opened it, and where it belongs again once the dialog
  // is gone. Read during render rather than in an effect: React applies
  // `autoFocus` inside the commit itself, before this component has any layout
  // effect running, so by then the keyboard is already inside the panel. The
  // `focusin` claim below corrects the guess while the dialog is open.
  // `undefined` = not captured yet; `null` = nothing was focused on open.
  const openerRef = useRef<HTMLElement | null | undefined>(undefined)
  if (openerRef.current === undefined)
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // A context menu above the dialog owns the first Escape.
      if (e.key === 'Escape' && !contextMenuIsOpen()) onClose()
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [onClose])

  /**
   * The modal contract, once per open: take the desk out of the tab order,
   * land the keyboard inside, keep it inside, and hand focus back on the way
   * out. Deliberately not keyed on `onClose` — callers pass a fresh arrow
   * function every render, and re-running this would yank focus out of a field
   * the moment dialog state changes. Layout rather than passive: the cleanup
   * has to run while the panel is still attached, because detaching it already
   * drops focus to <body> and the restore below could then never tell that the
   * dialog was the one holding the keyboard.
   */
  useLayoutEffect(() => {
    const overlay = overlayRef.current
    const panel = panelRef.current
    if (overlay === null || panel === null) return

    openOverlays.add(overlay)
    syncInert()

    // A field the caller already focused (the form dialogs' `autoFocus`) wins;
    // otherwise start on the first control in the body rather than on the
    // close button, which is merely first in DOM order.
    if (!panel.contains(document.activeElement)) {
      const body = panel.querySelector<HTMLElement>('.dialog-body')
      const list =
        (body !== null && focusableWithin(body)[0]) || focusableWithin(panel)[0]
      if (list !== undefined) list.focus()
      else panel.focus()
    }

    // A dialog opened by clicking a menu row is committed in the same render
    // that dismisses the menu, and the menu hands focus back to its own trigger
    // only after we captured that row — detached by then, so restoring to it is
    // a no-op and the keyboard lands on <body>. Focus arriving from outside
    // every overlay while we are up is the better answer: it records where the
    // app actually parked the keyboard.
    const claim = (e: FocusEvent): void => {
      const t = e.target
      if (t === document.body || !(t instanceof HTMLElement)) return
      if (t.closest('.dialog-overlay') !== null) return
      openerRef.current = t
    }
    document.addEventListener('focusin', claim)

    const contain = (e: KeyboardEvent): void => {
      if (e.key !== 'Tab') return
      const stops = focusableWithin(panel)
      if (stops.length === 0) {
        e.preventDefault()
        panel.focus()
        return
      }
      const first = stops[0]
      const last = stops[stops.length - 1]
      const active = document.activeElement
      // Focus that escaped the panel (a click on the desk behind, a control
      // removed from under it) comes straight back.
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
      openOverlays.delete(overlay)
      syncInert()
      // Only reclaim focus if the dialog still held it: an action that closed
      // the dialog by moving elsewhere (opening a repo, switching desks) has
      // already placed the keyboard where it meant it to be. A target inside
      // our own overlay goes away with us, so it is not a place to go back to.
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
  /** Deeper detail behind the info dot, on top of the visible hint. */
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

