// Saves what the watch sends. Kept free of React Native so tests/ can pin it.
//
// Delivery is at least once: the watch resends an entry until the phone says
// it is saved, and the app can die between the save and that answer. So each
// set is recognised by the time it was tapped, and saving it twice does
// nothing.

import type { Exercise, Workout, WorkoutSet } from "@lift/core/types"
import { editedWeight, isCardioCategory, setFormError } from "@lift/core/setLogger"
import { toKg } from "@lift/core/units"
import type { TimerMark } from "@lift/core/restTimer"
import { newestSetAt } from "../state/dayRollover"
import { tapTime } from "./state"

/** How long a change waits for a set that has not arrived yet. */
const EARLY_MS = 24 * 60 * 60 * 1000

interface EntryBase {
  id: string
  account: string
  /** The tap time on the watch, epoch milliseconds. */
  at: number
  /** The workout day it belongs to. */
  date: string
}

/** A change to one logged set. */
interface ChangeBase extends EntryBase {
  exerciseId: number
  /** The set's tap time. */
  target: number
  /** The set's id on the phone, or null if the watch had no answer about that
   *  set yet. Tells apart imported sets that share one time. */
  setId: number | null
}

export type WatchEntry =
  | (EntryBase & { kind: "set"; exerciseId: number; weight: number; unit: "kg" | "lb"; reps: number })
  | (ChangeBase & { kind: "edit"; weight: number; unit: "kg" | "lb"; reps: number })
  | (ChangeBase & { kind: "delete" })
  | (EntryBase & { kind: "reset" | "stop"; name: string })

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v)

/** Null for anything this build does not understand. */
export function parseWatchEntry(json: string): WatchEntry | null {
  let v: Record<string, unknown>
  try {
    v = JSON.parse(json) as Record<string, unknown>
  } catch {
    return null
  }
  if (!v || typeof v !== "object") return null
  const { id, account, at, date, kind } = v
  if (typeof id !== "string" || typeof account !== "string" || !isNumber(at)) return null
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  const base = { id, account, at, date }
  if (kind === "set" || kind === "edit" || kind === "delete") {
    const { exerciseId, weight, unit, reps, target } = v
    if (!isNumber(exerciseId)) return null
    const setId = isNumber(v.setId) ? v.setId : null
    if (kind === "delete") return isNumber(target) ? { ...base, kind, exerciseId, target, setId } : null
    if (!isNumber(weight) || !isNumber(reps)) return null
    if (unit !== "kg" && unit !== "lb") return null
    if (kind === "set") return { ...base, kind, exerciseId, weight, unit, reps }
    return isNumber(target) ? { ...base, kind, exerciseId, target, setId, weight, unit, reps } : null
  }
  if (kind === "reset" || kind === "stop") {
    return { ...base, kind, name: typeof v.name === "string" ? v.name : "" }
  }
  return null
}

export interface EntryApi {
  getWorkoutByDate(date: string): Promise<Workout | null>
  getExercise(id: number): Promise<Exercise | null>
  startPlannedWorkout(id: number): Promise<void>
  logPlannedSet(setId: number, patch: { weight: number; reps: number; created_at: string }): Promise<unknown>
  updateSet(setId: number, patch: { weight?: number; reps: number }): Promise<unknown>
  deleteSet(setId: number): Promise<unknown>
  logSet(
    date: string,
    exerciseId: number,
    input: { weight: number; reps: number; created_at: string }
  ): Promise<unknown>
}

export interface EntryTimer {
  cutoffS(): number
  getMark(): TimerMark | null
  setLogged(name: string, atMs: number, date: string): void
  reset(name: string, date: string, atMs: number): void
  stop(date: string, atMs: number): void
}

/** The logged set a change is about. Two sets can share a time (an import), so
 *  then only the id decides, and with no match nothing is touched. */
function findTarget(sets: readonly WorkoutSet[], target: number, setId: number | null) {
  const matches = sets.filter((s) => !s.is_planned && tapTime(s) === target)
  return matches.length === 1 ? matches[0] : matches.find((s) => s.id === setId)
}

/** "rejected" means it can never be saved. "early" means the set it changes
 *  has not arrived, so it stays queued and the next run tries again. An engine failure throws instead,
 *  and the entry stays queued. */
export async function applyWatchEntry(
  entry: WatchEntry,
  api: EntryApi,
  timer: EntryTimer,
  now: () => number
): Promise<"saved" | "rejected" | "early"> {
  const workout = await api.getWorkoutByDate(entry.date)
  const newest = newestSetAt(workout)
  const fresh = () => now() - entry.at < timer.cutoffS() * 1000

  const we =
    "exerciseId" in entry ? workout?.exercises.find((e) => e.exercise.id === entry.exerciseId) : undefined

  if (entry.kind === "edit" || entry.kind === "delete") {
    const set = findTarget(we?.sets ?? [], entry.target, entry.setId)
    if (!set && entry.setId == null && now() - entry.at < EARLY_MS) return "early"
    if (entry.kind === "delete") {
      // The rest timer follows by itself: it watches for the set it counts from.
      if (set) await api.deleteSet(set.id)
      return "saved"
    }
    if (!we || !set) return "rejected"
    const isCardio = isCardioCategory(we.exercise.category)
    if (setFormError(entry.weight, entry.reps, isCardio)) return "rejected"
    const weight = editedWeight(entry.weight, set.weight, entry.unit, isCardio)
    await api.updateSet(set.id, { ...(weight === undefined ? {} : { weight }), reps: entry.reps })
    return "saved"
  }

  if (entry.kind !== "set") {
    // A later set, or a later reset or stop on the phone, has taken over.
    const mark = timer.getMark()
    if ((newest != null && newest > entry.at) || (mark && mark.atMs >= entry.at)) return "saved"
    if (entry.kind === "stop") timer.stop(entry.date, entry.at)
    else if (fresh()) timer.reset(entry.name, entry.date, entry.at)
    return "saved"
  }

  if (we?.sets.some((s) => !s.is_planned && tapTime(s) === entry.at)) return "saved"

  const exercise = we?.exercise ?? (await api.getExercise(entry.exerciseId))
  if (!exercise) return "rejected"
  const isCardio = isCardioCategory(exercise.category)
  if (setFormError(entry.weight, entry.reps, isCardio)) return "rejected"

  const values = {
    weight: isCardio ? entry.weight : toKg(entry.weight, entry.unit),
    reps: entry.reps,
    created_at: new Date(entry.at).toISOString(),
  }
  // Logging on the watch is doing the workout, so a planned one starts.
  if (workout?.status === "planned") await api.startPlannedWorkout(workout.id)
  // Like the phone's Save: the next planned set is logged in place.
  const planned = we?.sets.find((s) => s.is_planned)
  if (planned) await api.logPlannedSet(planned.id, values)
  else await api.logSet(entry.date, entry.exerciseId, values)

  const mark = timer.getMark()
  const latest = (newest == null || entry.at > newest) && (!mark || entry.at > mark.atMs)
  if (latest && fresh()) timer.setLogged(exercise.name, entry.at, entry.date)
  return "saved"
}
