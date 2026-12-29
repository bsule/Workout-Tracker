"use client"

import { Suspense, useLayoutEffect, useState } from "react"
import { FullPageLoader } from "@/components/ui/Spinner"

/**
 * Drops a page's state when you leave it. With Cache Components, Next keeps
 * the last few pages mounted in a hidden <Activity>, which would bring back a
 * half-typed set or an open selection instead of a fresh page. Each
 * template.tsx renders this inside that boundary: its effect is destroyed on
 * hide, which empties the hidden page and keys the next visit anew.
 *
 * The Suspense has to be in here. A page whose shell is still on its way
 * suspends, and a boundary above this component would hide it too: that runs
 * the cleanup, which drops the page, which un-suspends, and so on until React
 * gives up and the whole app shows an error screen.
 */
export function FreshOnReturn({ children }: { children: React.ReactNode }) {
  const [page, setPage] = useState({ visit: 0, hidden: false })

  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- unhide on return
    setPage((p) => (p.hidden ? { ...p, hidden: false } : p))
    return () => setPage((p) => ({ visit: p.visit + 1, hidden: true }))
  }, [])

  return page.hidden ? null : (
    <Suspense key={page.visit} fallback={<FullPageLoader />}>
      {children}
    </Suspense>
  )
}
