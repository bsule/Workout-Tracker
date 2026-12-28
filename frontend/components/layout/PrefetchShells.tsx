"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { useAuth } from "@/components/auth/AuthProvider"
import { ROUTE_SHELLS } from "@/lib/routeShells"

/**
 * Once signed in, fetches each route's shell so later taps need no network.
 * Coming back to the tab or online fetches whatever has expired (staleTimes in
 * next.config).
 */
export function PrefetchShells() {
  const router = useRouter()
  const signedIn = !!useAuth().user

  useEffect(() => {
    if (!signedIn) return
    const prefetch = () => {
      if (document.visibilityState === "hidden" || !navigator.onLine) return
      for (const href of ROUTE_SHELLS) router.prefetch(href)
    }
    prefetch()
    document.addEventListener("visibilitychange", prefetch)
    window.addEventListener("online", prefetch)
    return () => {
      document.removeEventListener("visibilitychange", prefetch)
      window.removeEventListener("online", prefetch)
    }
  }, [signedIn, router])

  return null
}
