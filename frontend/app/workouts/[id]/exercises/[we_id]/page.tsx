"use client"

import Link from "next/link"
import { use, useEffect, useMemo } from "react"
import { useRouter } from "next/navigation"
import { ChevronLeft } from "lucide-react"
import { useStore, useHydrated } from "@/lib/store"
import { FullPageLoader } from "@/components/ui/Spinner"
import { getWorkoutQ } from "@/lib/store/queries"
import { useAuth } from "@/components/auth/AuthProvider"
import { ExerciseLoggerView } from "@/components/workouts/ExerciseLoggerView"
import { useDropEmptyExercise } from "@/components/workouts/useDropEmptyExercise"

export default function ExerciseLoggerPage({
  params,
}: {
  params: Promise<{ id: string; we_id: string }>
}) {
  const { id, we_id } = use(params)
  const router = useRouter()
  const { user, loading } = useAuth()
  const hydrated = useHydrated()
  // Subscribe to the snapshot reference so we re-render on any mutation.
  // Materialization is done via useMemo below: calling getWorkoutQ inside
  // useStore directly would trip useSyncExternalStore's getSnapshot cache.
  const snapshot = useStore((s) => s.snapshot)

  const workout = useMemo(
    () => (hydrated ? getWorkoutQ(Number(id)) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hydrated, id, snapshot],
  )
  const we = useMemo(
    () => workout?.exercises.find((e) => e.id === Number(we_id)) ?? null,
    [workout, we_id],
  )

  useEffect(() => {
    if (!loading && !user) router.replace("/login")
  }, [user, loading, router])

  useDropEmptyExercise(Number(id), Number(we_id))

  if (loading || !user || !hydrated) {
    return <FullPageLoader />
  }

  if (!workout || !we) {
    return (
      <div className="mx-auto max-w-2xl space-y-3 px-4 py-6 sm:py-10">
        <Link
          href={workout ? `/workouts/date/${workout.date}` : "/workouts"}
          className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
        >
          <ChevronLeft className="size-4" />
          Workout
        </Link>
        <p className="text-sm text-muted-foreground">Exercise not found.</p>
      </div>
    )
  }

  return (
    <ExerciseLoggerView
      workoutDate={workout.date}
      isPlanned={workout.status === "planned"}
      exercise={we.exercise}
      weId={we.id}
      sets={we.sets}
      note={we.note}
      onExerciseDeleted={() => router.replace(`/workouts/date/${workout.date}`)}
    />
  )
}
