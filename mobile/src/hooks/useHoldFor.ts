import { useCallback, useEffect, useRef, useState } from "react"

/**
 * A flag that is true for `ms` after the last `hold()`. The set logger uses it
 * to put work that can wait (re-reading an exercise's whole history) after the
 * animations of a save instead of in the middle of them.
 */
export function useHoldFor(ms: number): [held: boolean, hold: () => void] {
  const [held, setHeld] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hold = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    setHeld(true)
    timer.current = setTimeout(() => {
      timer.current = null
      setHeld(false)
    }, ms)
  }, [ms])
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    []
  )
  return [held, hold]
}
