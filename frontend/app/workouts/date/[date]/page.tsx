"use client"

import { use } from "react"
import { DayView } from "@/components/workouts/DayView"
import { useRequireUser } from "@/components/auth/AuthProvider"
import { FullPageLoader } from "@/components/ui/Spinner"

export default function DayPage({
  params,
}: {
  params: Promise<{ date: string }>
}) {
  const { date } = use(params)
  const { user, loading } = useRequireUser()

  if (loading || !user) {
    return <FullPageLoader />
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-6 sm:py-10">
      <DayView date={date} />
    </div>
  )
}
