import { useEffect, useRef, useState, type RefObject } from 'react'

function canReveal(): boolean {
  return (
    typeof window !== 'undefined' &&
    'IntersectionObserver' in window &&
    typeof window.matchMedia === 'function' &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

/** Gives sections a progressive reveal without hiding content when motion is unavailable. */
export function useReveal<T extends HTMLElement>(): { ref: RefObject<T | null>; revealed: boolean } {
  const ref = useRef<T | null>(null)
  const [revealed, setRevealed] = useState(() => !canReveal())

  useEffect(() => {
    if (!canReveal() || !ref.current) {
      setRevealed(true)
      return
    }

    const element = ref.current
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setRevealed(true)
          observer.disconnect()
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -32px' },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return { ref, revealed }
}
