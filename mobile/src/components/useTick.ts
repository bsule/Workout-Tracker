import { useEffect, useState } from "react"

/** Re-render every `ms` while `running`, for a value read from Date.now(). */
export function useTick(running: boolean, ms = 100) {
  const [, force] = useState(0)
  useEffect(() => {
    if (!running) return
    const id = setInterval(() => force((c) => c + 1), ms)
    return () => clearInterval(id)
  }, [running, ms])
}
