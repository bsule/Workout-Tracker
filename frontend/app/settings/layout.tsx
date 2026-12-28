"use client"

import { useRequireUser } from "@/components/auth/AuthProvider"
import { FullPageLoader } from "@/components/ui/Spinner"

/** Every settings page needs a signed-in user; send anyone else to log in. */
export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const { user, loading } = useRequireUser()

  if (loading || !user) return <FullPageLoader />
  return <>{children}</>
}
