import type { QueryOptions } from "@lift/engine-client/react"

/**
 * The set logger reads its workout by date, or by id when a caller passes no
 * date. Hooks cannot be called conditionally, so the unused one stays
 * mounted; `enabled: false` keeps it from reading. (`active: false` still
 * reads once, which read `workout:0` on every logger opened with a date.)
 */
export function loggerWorkoutQueries(
  screen: QueryOptions,
  dayDate: string | null | undefined,
  resolvedWorkoutId: number | null
) {
  const enabled = screen.enabled ?? true
  const byDate = dayDate != null
  const byId = !byDate && resolvedWorkoutId != null
  return {
    date: dayDate ?? "",
    workoutId: byId ? resolvedWorkoutId! : 0,
    byDate: { ...screen, enabled: enabled && byDate },
    byId: { ...screen, enabled: enabled && byId },
  }
}
