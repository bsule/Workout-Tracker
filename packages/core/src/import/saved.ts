import { flushNow } from "../store/persist"
import type { Snapshot } from "../store/schema"
import { weightKey } from "../units"
import type { ImportMode, ImportResult } from "./fitnotesCsv"

/**
 * The import was applied to the in-memory store, but writing it to storage
 * failed. The data is live and the store retries the save on its own, so the
 * UI must not report "Import failed": the user would import again (and get
 * duplicates) or close the tab (and lose it, since bulk imports skip the
 * crash log).
 */
export class ImportNotSavedError extends Error {
  readonly result: ImportResult
  readonly saveError: unknown

  constructor(result: ImportResult, saveError: unknown) {
    const cause = saveError instanceof Error ? saveError.message : String(saveError)
    super(
      `The import is done, but it could not be saved yet (${cause}). Lift will keep trying. Keep this tab open until it saves.`
    )
    this.name = "ImportNotSavedError"
    this.result = result
    this.saveError = saveError
  }
}

/** Replace mode's starting point. Gyms and settings stay on purpose. */
export function clearedForReplace(s: Snapshot): Snapshot {
  return { ...s, exercises: [], workouts: [], workout_exercises: [], sets: [], day_notes: [] }
}

/**
 * Hands out the order of the next exercise row in a workout, counting the
 * device's rows (merge) and every row taken since. One per import. The
 * device's rows are counted on the first call.
 */
export function siblingOrders(snap: Snapshot, mode: ImportMode): (workoutId: number) => number {
  let counts: Map<number, number> | null = null
  return (workoutId) => {
    if (!counts) {
      counts = new Map()
      if (mode === "merge") {
        for (const x of snap.workout_exercises) {
          counts.set(x.workout_id, (counts.get(x.workout_id) ?? 0) + 1)
        }
      }
    }
    const order = counts.get(workoutId) ?? 0
    counts.set(workoutId, order + 1)
    return order
  }
}

/** `base` with an import's new rows at the end of each table. */
export function appendRows(
  base: Snapshot,
  added: Pick<Snapshot, "exercises" | "workouts" | "workout_exercises" | "sets">
): Snapshot {
  const join = <T>(rows: T[], more: T[]) => (more.length ? [...rows, ...more] : rows)
  return {
    ...base,
    exercises: join(base.exercises, added.exercises),
    workouts: join(base.workouts, added.workouts),
    workout_exercises: join(base.workout_exercises, added.workout_exercises),
    sets: join(base.sets, added.sets),
  }
}

/** Wait for the save after an applied import. `sameStore` is the
 *  captureStoreSession() taken before anything was applied. A failed save while the same
 *  store is still loaded rejects with ImportNotSavedError (carrying the
 *  result): the data is in memory and the store retries. If the store was
 *  closed or switched meanwhile, the imported data is gone with it, so the
 *  raw error is a real failure. */
export async function saveImported(
  result: ImportResult,
  sameStore: () => void
): Promise<ImportResult> {
  try {
    await flushNow()
  } catch (e) {
    try {
      sameStore()
    } catch {
      throw e
    }
    throw new ImportNotSavedError(result, e)
  }
  return result
}

/** What makes two sets the same set when a file is merged in: weight (by
 *  weightKey, so float noise from another device or a lb conversion
 *  matches), reps, distance and time. */
export function setValueKey(s: {
  weight_kg?: number | null
  reps?: number | null
  distance_m?: number | null
  time_seconds?: number | null
}): string {
  const w = typeof s.weight_kg === "number" ? String(weightKey(s.weight_kg)) : "-"
  const n = (v: number | null | undefined) => (typeof v === "number" ? String(v) : "-")
  return `${w}|${n(s.reps)}|${n(s.distance_m)}|${n(s.time_seconds)}`
}
