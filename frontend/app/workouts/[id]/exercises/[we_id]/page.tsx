"use client"

import { use, useMemo } from "react"
import { useRouter } from "next/navigation"
import { useStore, useHydrated } from "@/lib/store"
import { FullPageLoader } from "@/components/ui/Spinner"
import { getWorkoutQ } from "@lift/core/store/queries"
import { queryAt } from "@/lib/store/queryAt"
import { useRequireUser } from "@/components/auth/AuthProvider"
import { ExerciseLoggerView, ExerciseNotFound } from "@/components/workouts/ExerciseLoggerView"
import { useDropEmptyExercise } from "@/components/workouts/useDropEmptyExercise"

export default function ExerciseLoggerPage({
  params,
}: {
  params: Promise<{ id: string; we_id: string }>
}) {
  const { id, we_id } = use(params)
  const router = useRouter()
  const { user, loading } = useRequireUser()
  const hydrated = useHydrated()
  // Subscribe to the snapshot reference so we re-render on any mutation.
  // Materialization is done via useMemo below: calling getWorkoutQ inside
  // useStore directly would trip useSyncExternalStore's getSnapshot cache.
  const snapshot = useStore((s) => s.snapshot)

  const workout = useMemo(
    () => (hydrated ? queryAt(snapshot, () => getWorkoutQ(Number(id))) : null),
    [hydrated, id, snapshot],
  )
  const we = useMemo(
    () => workout?.exercises.find((e) => e.id === Number(we_id)) ?? null,
    [workout, we_id],
  )

  useDropEmptyExercise(Number(id), Number(we_id))

  if (loading || !user || !hydrated) {
    return <FullPageLoader />
  }

  if (!workout || !we) {
    return <ExerciseNotFound href={workout ? `/workouts/date/${workout.date}` : "/workouts"} />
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
