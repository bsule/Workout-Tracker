"use client"

import { useEffect, useRef } from "react"
import { deleteWorkout, localApi as api } from "@/lib/store"
import { getWorkoutQ } from "@lift/core/store/queries"
import { isEmptyExercise, isEmptyWorkoutShell } from "@lift/core/workouts"

/**
 * On leaving the set logger, if this exercise has no set and no note, drop
 * the empty row so it doesn't show up as a ghost on the day view. If that
 * leaves an empty shell of a workout (core isEmptyWorkoutShell), delete the
 * workout too. Null ids: nothing to clean up yet.
 *
 * The check runs a tick after unmount and is skipped when the same page
 * mounted again in between: React's dev double-mount would otherwise run it
 * on arrival.
 */
export function useDropEmptyExercise(workoutId: number | null, weId: number | null) {
  const activeKey = useRef<string | null>(null)
  useEffect(() => {
    if (workoutId == null || weId == null) return
    const key = `${workoutId}:${weId}`
    activeKey.current = key
    return () => {
      activeKey.current = null
      setTimeout(() => {
        if (activeKey.current === key) return
        const w = getWorkoutQ(workoutId)
        if (!w) return
        const currentWe = w.exercises.find((e) => e.id === weId)
        if (!currentWe || !isEmptyExercise(currentWe)) return
        if (w.exercises.length === 1 && isEmptyWorkoutShell(w)) {
          deleteWorkout(workoutId)
        } else {
          void api.removeExerciseFromWorkout(workoutId, weId)
        }
      }, 0)
    }
  }, [workoutId, weId])
}
