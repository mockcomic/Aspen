import { useLayoutEffect, useRef } from 'react'
import type { JSX } from 'react'
import { useStore, useStoreState } from '../store'

export function Toasts(): JSX.Element {
  const state = useStoreState()
  const store = useStore()
  const itemsRef = useRef(new Map<number, HTMLDivElement>())
  const lastTops = useRef(new Map<number, number>())

  // Keep the stack continuous: when a toast arrives or leaves, the toasts
  // already on screen ease to their new rows instead of jumping. New toasts
  // skip the shift — their own entrance plays — and reduced motion shifts
  // instantly. The inversion rides the `translate` property so it composes
  // with the entrance animation's `transform` instead of fighting it.
  useLayoutEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const nextTops = new Map<number, number>()
    for (const t of state.toasts) {
      const el = itemsRef.current.get(t.id)
      if (el === undefined) continue
      const top = el.getBoundingClientRect().top
      const last = lastTops.current.get(t.id)
      if (last !== undefined && !reduced && last !== top) {
        el.style.transition = 'none'
        el.style.translate = `0px ${last - top}px`
        requestAnimationFrame(() => {
          el.style.transition = 'translate var(--motion-fast) var(--ease-arrive)'
          el.style.translate = '0px 0px'
        })
      }
      nextTops.set(t.id, top)
    }
    lastTops.current = nextTops
  }, [state.toasts])

  return (
    <div className="toasts" aria-live="polite">
      {state.toasts.map(t => (
        <div
          key={t.id}
          ref={el => {
            if (el !== null) itemsRef.current.set(t.id, el)
            else itemsRef.current.delete(t.id)
          }}
          className={`toast ${t.kind}${t.leaving === true ? ' toast-out' : ''}`}
        >
          <div className="toast-body">
            <span className="toast-text">{t.text}</span>
            {t.actions !== undefined && t.actions.length > 0 && (
              <span className="toast-buttons">
                {t.actions.map(a => (
                  <button
                    key={a.label}
                    className="mini"
                    onClick={() => {
                      store.dismissToast(t.id)
                      a.onClick()
                    }}
                  >
                    {a.label}
                  </button>
                ))}
              </span>
            )}
          </div>
          <button
            className="toast-close"
            aria-label="Dismiss"
            onClick={() => store.dismissToast(t.id)}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  )
}