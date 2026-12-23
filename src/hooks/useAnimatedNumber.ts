import { useEffect, useState } from 'react'

function reducedMotion(): boolean {
  return (
    typeof window === 'undefined' ||
    import.meta.env.MODE === 'test' ||
    typeof window.matchMedia !== 'function' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

/** Animates a numeric value while keeping reduced-motion and test environments deterministic. */
export function useAnimatedNumber(value: number | null, duration = 720): number | null {
  const [animated, setAnimated] = useState(value === null ? null : 0)
  const immediate = reducedMotion() || typeof window.requestAnimationFrame !== 'function'

  useEffect(() => {
    if (value === null || immediate) return

    const from = animated ?? 0
    if (from === value) return

    let frame = 0
    const started = performance.now()
    const tick = (now: number) => {
      const progress = Math.min(1, (now - started) / duration)
      const eased = 1 - Math.pow(1 - progress, 3)
      setAnimated(Math.round(from + (value - from) * eased))
      if (progress < 1) frame = window.requestAnimationFrame(tick)
    }
    frame = window.requestAnimationFrame(tick)

    return () => window.cancelAnimationFrame(frame)
    // The current displayed value is deliberately captured when a new target arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, duration, immediate])

  return value === null || immediate ? value : animated
}
