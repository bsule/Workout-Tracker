"use client"

import { use, useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import {
  addExerciseToWorkout,
  createWorkout,
  getWorkoutByDateQ,
  listExercisesQ,
  useHydrated,
  useStore,
} from "@/lib/store"
import { FullPageLoader } from "@/components/ui/Spinner"
import { useRequireUser } from "@/components/auth/AuthProvider"
import { ExerciseLoggerView, ExerciseNotFound } from "@/components/workouts/ExerciseLoggerView"
import { useDropEmptyExercise } from "@/components/workouts/useDropEmptyExercise"
import { DATE_RE } from "@/lib/activeDate"
import { loggerHref } from "@/lib/loggerHref"
import { queryAt } from "@/lib/store/queryAt"
import { todayString } from "@lift/core/dates"
import type { Exercise } from "@/types"

/**
 * The set logger before the workout or its exercise row exists (mobile's
 * `pendingCreate`). Nothing is written until the first saved set, which
 * creates the workout (or reuses that day's), adds the exercise and logs the
 * set in one batch. The page then stays up on the new row and only the address
 * changes to the real logger route: navigating there remounted the form and
 * wiped anything typed right after the save. Backing out creates nothing. If
 * the day's workout already has this exercise, this redirects.
 */
export default function PendingLoggerPage({
  params,
}: {
  params: Promise<{ date: string; exerciseId: string }>
}) {
  const { date, exerciseId: exerciseIdParam } = use(params)
  const exerciseId = Number(exerciseIdParam)
  const router = useRouter()
  const { user, loading } = useRequireUser()
  const hydrated = useHydrated()
  const snapshot = useStore((s) => s.snapshot)

  const exercise = useMemo<Exercise | null>(() => {
    if (!hydrated) return null
    return queryAt(snapshot, () => listExercisesQ()).find((e) => e.id === exerciseId) ?? null
  }, [hydrated, snapshot, exerciseId])

  const existingWorkout = useMemo(
    () => (hydrated && DATE_RE.test(date) ? queryAt(snapshot, () => getWorkoutByDateQ(date)) : null),
    [hydrated, date, snapshot]
  )
  const existingWe =
    existingWorkout?.exercises.find((e) => e.exercise.id === exerciseId) ?? null

  const createdWorkoutId = useRef<number | null>(null)
  const navigated = useRef(false)
  // Only a row this page made: one that was already there belongs to the real
  // route, which the effect below hands over to.
  const [created, setCreated] = useState<{ workoutId: number; weId: number } | null>(null)
  useDropEmptyExercise(created?.workoutId ?? null, created?.weId ?? null)

  // Already on that day's workout: log against the real row instead.
  useEffect(() => {
    if (navigated.current || !existingWorkout || !existingWe) return
    navigated.current = true
    router.replace(loggerHref(existingWorkout.id, existingWe.id))
  }, [existingWorkout, existingWe, router])

  if (loading || !user || !hydrated) {
    return <FullPageLoader />
  }

  if (!exercise || !DATE_RE.test(date)) {
    return <ExerciseNotFound href={DATE_RE.test(date) ? `/workouts/date/${date}` : "/workouts"} />
  }

  // A future day's workout is a plan, so its first save adds a target, the
  // same as the real route on a planned workout. createWorkout infers the
  // same status from the date.
  const isPlanned = existingWorkout
    ? existingWorkout.status === "planned"
    : date > todayString()

  // Once the row exists this shows the real row: for good after the first
  // save, or until the redirect lands if it was already there.
  return (
    <ExerciseLoggerView
      workoutDate={date}
      isPlanned={isPlanned}
      exercise={existingWe?.exercise ?? exercise}
      weId={existingWe?.id ?? null}
      sets={existingWe?.sets ?? []}
      note={existingWe?.note ?? ""}
      createTarget={() => {
        const wid = getWorkoutByDateQ(date)?.id ?? createWorkout(date).row.id
        createdWorkoutId.current = wid
        return addExerciseToWorkout(wid, exercise.id).id
      }}
      onCreated={(weId) => {
        const wid = createdWorkoutId.current
        if (wid == null) return
        navigated.current = true
        setCreated({ workoutId: wid, weId })
        // Next.js keeps its router in step with replaceState, so a reload or
        // a shared link opens the real route.
        window.history.replaceState(null, "", loggerHref(wid, weId))
      }}
      onExerciseDeleted={() => router.replace(`/workouts/date/${date}`)}
    />
  )
}
