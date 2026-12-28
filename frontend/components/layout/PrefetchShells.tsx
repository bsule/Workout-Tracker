"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { useAuth } from "@/components/auth/AuthProvider"
import { ROUTE_SHELLS } from "@/lib/routeShells"

/** Once signed in, fetches each route's shell so later taps need no network. */
export function PrefetchShells() {
  const router = useRouter()
  const signedIn = !!useAuth().user

  useEffect(() => {
    if (signedIn) for (const href of ROUTE_SHELLS) router.prefetch(href)
  }, [signedIn, router])

  return null
}
