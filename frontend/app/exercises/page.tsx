"use client"

import { Suspense, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { ExercisePicker } from "@/components/exercises/ExercisePicker"
import { useRequireUser } from "@/components/auth/AuthProvider"
import { FullPageLoader } from "@/components/ui/Spinner"
import { pendingLoggerHref } from "@/lib/loggerHref"
import type { Exercise } from "@/types"

export default function ExercisesPage() {
  return (
    <Suspense fallback={<FullPageLoader />}>
      <ExercisesPageInner />
    </Suspense>
  )
}

function ExercisesPageInner() {
  const router = useRouter()
  const params = useSearchParams()
  const forDate = params.get("forDate")
  const isPickMode = Boolean(forDate)
  const { user, loading } = useRequireUser()
  const [pickerView, setPickerView] = useState<"list" | "new">("list")

  // Straight to the set logger for that day. Nothing is created here: the
  // logger creates the workout and the exercise row on the first saved set,
  // so backing out of it leaves no empty workout behind.
  function pick(ex: Exercise) {
    if (!forDate) return
    router.replace(pendingLoggerHref(forDate, ex.id))
  }

  if (loading || !user) {
    return <FullPageLoader />
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-6 sm:py-10 space-y-4">
      {/* The picker's "New Exercise" form carries its own heading. */}
      {pickerView === "list" && (
        <h1 className="text-xl font-bold tracking-tight">
          {isPickMode ? "Choose Exercise" : "Exercises"}
        </h1>
      )}
      <ExercisePicker
        mode={isPickMode ? "pick" : "browse"}
        onPick={isPickMode ? pick : undefined}
        onViewChange={setPickerView}
      />
    </div>
  )
}
