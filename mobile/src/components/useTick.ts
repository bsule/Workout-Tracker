import { useEffect, useState } from "react"
import { watchElapsed } from "@lift/core/format"

/** While `running`, re-render when the whole seconds since `anchorMs` stop
 *  being `shownS`, the count this render put on screen. */
export function useTick(running: boolean, anchorMs: number | null, shownS: number) {
  const [, force] = useState(0)
  useEffect(() => {
    if (!running || anchorMs == null) return
    return watchElapsed(anchorMs, shownS, () => force((c) => c + 1))
  }, [running, anchorMs, shownS])
}
