"use client"

import { Suspense } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { BackLink } from "@/components/layout/BackLink"
import { useRequireUser } from "@/components/auth/AuthProvider"
import { NewExerciseForm } from "@/components/exercises/NewExerciseForm"
import { FullPageLoader } from "@/components/ui/Spinner"

export default function NewExercisePage() {
  return (
    <Suspense fallback={<FullPageLoader />}>
      <NewExercisePageInner />
    </Suspense>
  )
}

/**
 * Creates an exercise from the exercise list and returns to it. Adding one for
 * a day happens in the picker, not here.
 */
function NewExercisePageInner() {
  const router = useRouter()
  const params = useSearchParams()
  const { user, loading } = useRequireUser()

  if (loading || !user) return <FullPageLoader />

  return (
    <div className="mx-auto max-w-md space-y-6 px-4 py-6 sm:py-10">
      <BackLink href="/exercises" label="Exercises" />

      <h1 className="text-xl font-bold tracking-tight">New exercise</h1>

      <NewExerciseForm
        submitLabel="Create"
        initialName={params.get("name") ?? ""}
        onCreated={() => router.replace("/exercises")}
      />
    </div>
  )
}
