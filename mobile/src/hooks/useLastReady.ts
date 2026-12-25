import { useRef } from "react"
import { queryValue } from "@lift/engine-client/react"
import type { QueryState } from "@lift/engine-client"

/**
 * `queryValue`, but a query whose arguments changed keeps showing the last
 * loaded result until the new one arrives. A search list otherwise empties and
 * remounts on every letter, because each search is a query of its own.
 * The ref is written during render, which is safe: the write is idempotent.
 */
export function useLastReady<T>(state: QueryState<T>, fallback: T): T {
  const last = useRef(fallback)
  const value = queryValue(state, last.current)
  last.current = value
  return value
}
