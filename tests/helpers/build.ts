/**
 * Tiny snapshot builder for tests that need to assert on derived state
 * (indexes, queries, PR computation) without driving the full mutation API.
 *
 * Rows use explicit ids so assertions can reference them directly.
 */

import { emptySnapshot, type Snapshot, type SetRow } from "@lift/core/store/schema"
import { estimateOneRm } from "@lift/core/store/materialize"
import type { Category, ExerciseHistoryDay, ExerciseKind, HistorySet } from "@lift/core/types"

export function blankSnapshot(): Snapshot {
  return emptySnapshot("test-device")
}

export function exercise(
  id: number,
  name: string,
  category: Category = "chest",
  kind: ExerciseKind = "weight_reps"
) {
  return { id, name, category, kind, is_custom: true }
}

export function workout(id: number, date: string, gym = "", status: "planned" | "active" | "done" = "done") {
  return {
    id,
    date,
    status,
    started_at: null,
    finished_at: null,
    gym,
    notes: "",
    created_at: `${date}T08:00:00.000Z`,
  }
}

export function we(
  id: number,
  workoutId: number,
  exerciseId: number,
  order = 0,
  note = ""
) {
  return { id, workout_id: workoutId, exercise_id: exerciseId, order, note }
}

export function set(
  id: number,
  weId: number,
  fields: Partial<SetRow> & { weight?: number | null; reps?: number | null }
): SetRow {
  return {
    id,
    workout_exercise_id: weId,
    weight: fields.weight ?? null,
    reps: fields.reps ?? null,
    distance_m: fields.distance_m ?? null,
    distance_unit_display: fields.distance_unit_display ?? "",
    time_seconds: fields.time_seconds ?? null,
    is_planned: fields.is_planned ?? false,
    is_pr: fields.is_pr ?? false,
    was_pr: fields.was_pr ?? false,
    is_position_pr: fields.is_position_pr ?? false,
    was_position_pr: fields.was_position_pr ?? false,
    note: fields.note ?? "",
    order: fields.order ?? 0,
    created_at: fields.created_at ?? "2026-01-01T08:00:00.000Z",
  }
}

let nextHistoryId = 1
export function historySet(
  weight: number | null,
  reps: number | null,
  order: number,
  extra: Partial<HistorySet> = {}
): HistorySet {
  return {
    id: nextHistoryId++,
    weight,
    reps,
    distance_m: null,
    distance_unit_display: "m",
    time_seconds: null,
    is_pr: false,
    was_pr: false,
    is_position_pr: false,
    was_position_pr: false,
    note: "",
    order,
    position: weight == null ? 0 : order + 1,
    estimated_one_rm: estimateOneRm(weight, reps),
    ...extra,
  }
}

export function historyDay(date: string, sets: [number | null, number | null][]): ExerciseHistoryDay {
  return { date, note: "", sets: sets.map(([w, r], i) => historySet(w, r, i)) }
}

/** A repeatable sequence of integers below `max`. */
export function seededRandom(seed: number) {
  return (max: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed % max
  }
}
