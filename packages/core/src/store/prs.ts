/**
 * PR (personal record) computation.
 *
 * Pure snapshot -> snapshot functions, deliberately kept out of mutations.ts
 * so that persist.ts can reuse them when replaying the crash log without
 * creating a persist <-> mutations import cycle. Every code path that changes
 * a set (live mutation, crash-log replay, import, migration) must run these,
 * or the is_pr / is_position_pr flags stored on the rows go stale.
 */

import type { SetRow, Snapshot, WorkoutExerciseRow } from "./schema"
import type { Indexes } from "./indexes"
import { weightKey } from "../units"

type Effort = { weight: number; reps: number }

/**
 * Whether `o` matches or beats `s`: at least as heavy with at least as many
 * reps. So the earlier of two equal sets holds the record. Weights compare as
 * weightKey, never as raw floats: an imported set and a typed one can hold kg
 * values that differ in the third decimal while displaying the same number
 * (see units.ts).
 */
function coversEffort(o: Effort, s: Effort): boolean {
  return weightKey(o.weight) >= weightKey(s.weight) && o.reps >= s.reps
}

/**
 * Whether a set of (`weight`, `reps`) about to be added to `weId` would be the
 * current overall PR / position PR for `exerciseId`, and the position it
 * lands at. It applies the same rules recomputePrsForExercise does, with the
 * new set taken as the latest: any logged set that beats it or ties it rules
 * it out, overall and at its position. The web set logger calls it while the
 * user types. It is also the reference for the engine's predict_pr, which
 * mobile uses and which must give the same result (parity fixtures in
 * scripts/engine/command-fixtures.test.ts). `queued` holds sets already tapped
 * into `weId` whose mutation has not landed yet (a fast second tap on Save):
 * they count as logged sets after the existing ones, oldest first.
 */
export function predictPrFlags(
  indexes: Pick<Indexes, "workoutExercisesByExercise" | "setsByWorkoutExercise">,
  exerciseId: number,
  weId: number,
  weight: number,
  reps: number,
  queued: readonly Effort[] = []
): { isPr: boolean; isPosPr: boolean; position: number } {
  const wes = indexes.workoutExercisesByExercise.get(exerciseId) ?? []
  let isPr = true
  const targetSets = indexes.setsByWorkoutExercise.get(weId) ?? []
  let loggedInTarget = 0
  for (const s of targetSets) {
    if (s.is_planned) continue
    if (s.weight == null || s.reps == null) continue
    loggedInTarget++
  }
  const position = loggedInTarget + queued.length + 1
  let isPosPr = true
  const next: Effort = { weight, reps }
  // Queued sets sit at earlier positions, so they only bear on the overall PR.
  for (const prior of queued) {
    if (coversEffort(prior, next)) isPr = false
  }
  for (const we of wes) {
    const arr = (indexes.setsByWorkoutExercise.get(we.id) ?? [])
      .slice()
      .sort((a, b) => a.order - b.order || a.id - b.id)
    let posIdx = 0
    for (const s of arr) {
      if (s.is_planned) continue
      if (s.weight == null || s.reps == null) continue
      posIdx++
      const prior: Effort = { weight: s.weight, reps: s.reps }
      if (coversEffort(prior, next)) {
        isPr = false
        if (posIdx === position) isPosPr = false
      }
      if (!isPr && !isPosPr) return { isPr, isPosPr, position }
    }
  }
  return { isPr, isPosPr, position }
}

export function recomputePrsForWe(snap: Snapshot, weId: number): Snapshot {
  const we = snap.workout_exercises.find((x) => x.id === weId)
  if (!we) return snap
  return recomputePrsForExercise(snap, we.exercise_id)
}

/**
 * Same pass over several exercises, for mutations that touch a whole day
 * (deleting a workout) and imports, which touch all of
 * them. Duplicate ids are collapsed. The rows are split per exercise in one
 * walk of the snapshot, so the cost does not grow with exercises times rows.
 */
export function recomputePrsForExercises(
  snap: Snapshot,
  exerciseIds: Iterable<number>
): Snapshot {
  const ids = new Set(exerciseIds)
  if (ids.size === 0) return snap
  // PR logic only applies to weight×reps exercises. Cardio / time-only sets
  // are skipped, so their is_pr stays false. The first row per id decides,
  // and an exercise with no row (a built-in) counts as weight×reps.
  const decided = new Set<number>()
  for (const e of snap.exercises) {
    if (!ids.has(e.id) || decided.has(e.id)) continue
    decided.add(e.id)
    if (e.kind !== "weight_reps") ids.delete(e.id)
  }
  if (ids.size === 0) return snap

  // Where each exercise's sets sit in snap.sets, in array order.
  const groups = new Map<number, number[]>()
  const groupByWe = new Map<number, number[]>()
  const exercisesById = new Map<number, WorkoutExerciseRow>()
  for (const we of snap.workout_exercises) {
    if (!ids.has(we.exercise_id)) continue
    let group = groups.get(we.exercise_id)
    if (!group) groups.set(we.exercise_id, (group = []))
    groupByWe.set(we.id, group)
    exercisesById.set(we.id, we)
  }
  const workoutsById = new Map(snap.workouts.map((w) => [w.id, w]))
  const weToDate = new Map<number, string>()
  for (const we of exercisesById.values()) {
    const w = workoutsById.get(we.workout_id)
    if (w) weToDate.set(we.id, w.date)
  }
  snap.sets.forEach((s, i) => {
    groupByWe.get(s.workout_exercise_id)?.push(i)
  })

  const sets = snap.sets.slice()
  for (const group of groups.values()) {
    flagExercise(sets, group, exercisesById, weToDate)
  }
  return { ...snap, sets }
}

export function recomputePrsForExercise(snap: Snapshot, exerciseId: number): Snapshot {
  return recomputePrsForExercises(snap, [exerciseId])
}

/** Sets the four PR flags on one exercise's rows, `sets[i]` for i in `at`.
 *  A row whose flags do not change keeps its object. */
function flagExercise(
  sets: SetRow[],
  at: number[],
  exercisesById: Map<number, WorkoutExerciseRow>,
  weToDate: Map<number, string>
): void {
  // A set is PR iff no *other* set dominates it — past or future. Once a
  // later set beats it the gold star moves, and the dethroned set renders as
  // the muted "historical PR" star: was_pr, which holds when no *earlier* set
  // matched or beat it. Both are derived from the rows on every pass, never
  // carried over, so an edit, a delete or a set logged on a past day moves
  // them the same way an import would.
  const candidates: Array<SetRow & { weight: number; reps: number }> = []
  for (const i of at) {
    const s = sets[i]
    if (!s.is_planned && s.weight != null && s.reps != null) {
      candidates.push(s as SetRow & { weight: number; reps: number })
    }
  }
  const dateOf = (s: SetRow) => weToDate.get(s.workout_exercise_id) ?? ""
  const weOrderOf = (s: SetRow) =>
    exercisesById.get(s.workout_exercise_id)?.order ?? 0
  const ts = (s: SetRow) => Date.parse(s.created_at) || 0
  const isPriorTo = (o: SetRow, s: SetRow) => {
    const od = dateOf(o)
    const sd = dateOf(s)
    if (od !== sd) return od < sd
    const ow = weOrderOf(o)
    const sw = weOrderOf(s)
    if (ow !== sw) return ow < sw
    if (o.order !== s.order) return o.order < s.order
    const ot = ts(o)
    const st = ts(s)
    if (ot !== st) return ot < st
    return o.id < s.id
  }
  // predictPrFlags uses coversEffort too, so the set logger's preview and the
  // saved flag agree.

  type Cand = SetRow & { weight: number; reps: number }
  const computePrSets = (
    pool: Cand[]
  ): { current: Set<number>; historical: Set<number> } => {
    const current = new Set<number>()
    // Heaviest first, then most reps, with the earliest exact tie first.
    // Every preceding row can dominate this row iff it has at least as
    // many reps. One running maximum replaces the all-pairs comparison.
    const orderedByEffort = pool.slice().sort((a, b) =>
      weightKey(b.weight) - weightKey(a.weight) ||
      b.reps - a.reps ||
      (isPriorTo(a, b) ? -1 : isPriorTo(b, a) ? 1 : 0)
    )
    let maxReps = -Infinity
    for (const s of orderedByEffort) {
      if (s.reps > maxReps) current.add(s.id)
      maxReps = Math.max(maxReps, s.reps)
    }
    // An earlier set rules a set out when it dominates it or ties it, which
    // together is: at least as heavy with at least as many reps. Walk in date
    // order and keep only the earlier efforts no other earlier one covers.
    // That frontier holds at most one entry per rep count, so this runs on
    // every save without comparing each set against its whole history.
    const historical = new Set<number>()
    const ordered = pool
      .slice()
      .sort((a, b) => (isPriorTo(a, b) ? -1 : isPriorTo(b, a) ? 1 : 0))
    let frontier: Effort[] = []
    for (const s of ordered) {
      if (frontier.some((f) => coversEffort(f, s))) continue
      historical.add(s.id)
      frontier = frontier.filter((f) => !coversEffort(s, f))
      frontier.push(s)
    }
    return { current, historical }
  }

  const overall = computePrSets(candidates)

  // Position = index (1-based) in the order-sorted set list within each
  // workout_exercise. Group by position across all workout_exercises and
  // run the same PR pass per bucket so e.g. the heaviest-ever 2nd set is
  // marked even when a different workout's 1st set is heavier.
  const positionOf = new Map<number, number>()
  const byWe = new Map<number, Cand[]>()
  for (const c of candidates) {
    const arr = byWe.get(c.workout_exercise_id) ?? []
    arr.push(c)
    byWe.set(c.workout_exercise_id, arr)
  }
  for (const arr of byWe.values()) {
    arr.sort((a, b) => a.order - b.order || a.id - b.id)
    arr.forEach((c, i) => positionOf.set(c.id, i + 1))
  }
  const buckets = new Map<number, Cand[]>()
  for (const c of candidates) {
    const p = positionOf.get(c.id)!
    const arr = buckets.get(p) ?? []
    arr.push(c)
    buckets.set(p, arr)
  }
  const posCurrent = new Set<number>()
  const posHistorical = new Set<number>()
  for (const pool of buckets.values()) {
    const r = computePrSets(pool)
    r.current.forEach((id) => posCurrent.add(id))
    r.historical.forEach((id) => posHistorical.add(id))
  }

  for (const i of at) {
    const s = sets[i]
    if (s.is_planned || s.weight == null || s.reps == null) {
      if (!s.is_pr && !s.is_position_pr && !s.was_pr && !s.was_position_pr) {
        continue
      }
      sets[i] = {
        ...s,
        is_pr: false,
        was_pr: false,
        is_position_pr: false,
        was_position_pr: false,
      }
      continue
    }
    const isPr = overall.current.has(s.id)
    const wasPr = overall.historical.has(s.id)
    const isPosPr = posCurrent.has(s.id)
    const wasPosPr = posHistorical.has(s.id)
    if (
      s.is_pr === isPr &&
      s.was_pr === wasPr &&
      s.is_position_pr === isPosPr &&
      s.was_position_pr === wasPosPr
    ) {
      continue
    }
    sets[i] = {
      ...s,
      is_pr: isPr,
      was_pr: wasPr,
      is_position_pr: isPosPr,
      was_position_pr: wasPosPr,
    }
  }
}
