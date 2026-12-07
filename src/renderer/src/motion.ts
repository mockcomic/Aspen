import { useEffect, useRef, useState } from 'react'

export function useJustArmed(enabled: boolean, pulseMs = 500): boolean {
  const [armed, setArmed] = useState(false)
  const wasEnabled = useRef(enabled)

  useEffect(() => {
    const was = wasEnabled.current
    wasEnabled.current = enabled
    if (was || !enabled) return
    setArmed(true)
    const timer = setTimeout(() => setArmed(false), pulseMs)
    return () => clearTimeout(timer)
  }, [enabled, pulseMs])

  return armed
}
