"use client"

import { Fragment, useLayoutEffect, useState } from "react"

/**
 * Drops a page's state when you leave it. With Cache Components, Next keeps
 * the last few pages mounted in a hidden <Activity>, which would bring back a
 * half-typed set or an open selection instead of a fresh page. Each
 * template.tsx renders this inside that boundary: its effect is destroyed on
 * hide, which empties the hidden page and keys the next visit anew.
 */
export function FreshOnReturn({ children }: { children: React.ReactNode }) {
  const [page, setPage] = useState({ visit: 0, hidden: false })

  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- unhide on return
    setPage((p) => (p.hidden ? { ...p, hidden: false } : p))
    return () => setPage((p) => ({ visit: p.visit + 1, hidden: true }))
  }, [])

  return page.hidden ? null : <Fragment key={page.visit}>{children}</Fragment>
}
