// Writes the cases that `crates/lift-domain/tests/typescript_last_time.rs`
// checks the engine's `last_time` query against: seeded histories run through
// the TypeScript history query and the functions the "Last time" card used.
// Regenerate with `npx vitest run tests/lastTimeParity.test.ts -u`.

import { describe, expect, it } from "vitest"
import { getExerciseHistoryQ } from "@lift/core/store/queries"
import { topRepRecords, topRepRecordsByPosition } from "@lift/core/store/records"
import { lastSessionBefore } from "@lift/core/setLogger"
import { lastWorkoutTopSet } from "@lift/core/workouts"
import { weightKey } from "@lift/core/units"
import type { Snapshot } from "@lift/core/store/schema"
import { loadSnapshot } from "./helpers/store"
import { blankSnapshot, exercise, workout, we, set } from "./helpers/build"

const TODAY = "2026-03-15"

/** What the card computed on the phone from the exercise's whole history. */
function card(date: string) {
  const days = getExerciseHistoryQ(1)
  const last = lastSessionBefore(days, date)
  const prior = days.filter((d) => d.date !== date)
  return {
    last: last && { date: last.date, sets: last.sets.map(({ id, weight, reps }) => ({ id, weight, reps })) },
    top: topRepRecords(prior, 3),
    positions: [...topRepRecordsByPosition(prior, 3)]
      .sort(([a], [b]) => a - b)
      .map(([position, records]) => ({ position, records })),
    prefill: lastWorkoutTopSet(days, date),
  }
}

/** Small value pools, so equal weights and rep counts come up often. 56.699
 *  and 56.70 share a weight key; 100.001 beats 100 only as a raw float. */
function random(seed: number): Snapshot {
  let state = seed
  const next = (n: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return (state >>> 8) % n
  }
  const pick = <T>(values: T[]) => values[next(values.length)]
  const snap = blankSnapshot()
  const cardio = seed % 5 === 0
  snap.exercises = [exercise(1, "A", cardio ? "cardio" : "chest"), exercise(2, "B")]
  const dates = ["2026-02-20", "2026-03-01", "2026-03-08", "2026-03-10", TODAY, "2026-03-20"]
  let weId = 100
  // Every other history hands out ids backwards, so table order and id order
  // differ and a tie on `order` has to be settled by the id.
  let count = 0
  const nextId = () => (seed % 2 ? 1000 + count++ : 9000 - count++)
  dates.forEach((date, i) => {
    if (next(4) === 0) return
    const status = next(8) === 0 ? "planned" : next(2) === 0 ? "active" : "done"
    snap.workouts.push(workout(i + 1, date, "", status))
    // Up to two rows of the exercise on one day, and one of another.
    for (let row = next(3); row >= 0; row--) {
      const id = weId++
      snap.workout_exercises.push(we(id, i + 1, row === 2 ? 2 : 1, row, pick(["", "note"])))
      for (let n = next(6); n > 0; n--) {
        const imported = cardio && next(5) === 0
        snap.sets.push(
          set(nextId(), id, {
            weight: imported ? null : pick([null, 0, 20, 56.699, 56.7, 100, 100.001, 102.5, 102.5, 140]),
            reps: pick([null, 1, 3, 5, 5, 8, 8, 12]),
            time_seconds: imported ? 600 : null,
            is_planned: next(7) === 0,
            // Repeated and reversed orders: ties fall back to the id.
            order: next(4),
          })
        )
      }
    }
  })
  return snap
}

function edge(rows: [string, number | null, number | null, boolean?][]): Snapshot {
  const snap = blankSnapshot()
  snap.exercises = [exercise(1, "A")]
  rows.forEach(([date, weight, reps, planned], i) => {
    snap.workouts.push(workout(i + 1, date))
    snap.workout_exercises.push(we(100 + i, i + 1, 1))
    snap.sets.push(set(1000 + i, 100 + i, { weight, reps, is_planned: planned }))
  })
  return snap
}

describe("last_time fixtures", () => {
  it("matches the engine's fixture file", async () => {
    const snapshots = [
      edge([]),
      edge([[TODAY, 100, 5]]),
      edge([["2026-03-20", 100, 5]]),
      edge([["2026-03-01", 80, 5], ["2026-03-08", 100, 5, true]]),
      edge([["2026-03-01", 80, 5], ["2026-03-08", null, 5]]),
      // Same weight key: the newer day keeps the record, the raw top differs.
      edge([["2026-03-01", 56.7, 5], ["2026-03-08", 56.699, 5]]),
      // Equal weights: more reps first, and only three rows.
      edge([["2026-03-01", 100, 3], ["2026-03-02", 100, 5], ["2026-03-03", 100, 8], ["2026-03-04", 100, 12]]),
      ...Array.from({ length: 40 }, (_, i) => random(i + 1)),
    ]
    const cases = snapshots.map((snapshot) => {
      // Stamped with the clock otherwise, so the file would never match.
      snapshot.exported_at = "2026-03-15T00:00:00.000Z"
      loadSnapshot(snapshot)
      return { snapshot, exercise_id: 1, date: TODAY, expected: card(TODAY) }
    })

    // The data really holds the cases the fixture is for.
    expect(cases.some((c) => c.expected.last == null && c.expected.top.length > 0)).toBe(true)
    expect(cases.some((c) => c.expected.positions.length > 4)).toBe(true)
    expect(
      cases.some((c) => c.expected.top.some((a, i) => i > 0 && weightKey(a.weightKg) === weightKey(c.expected.top[i - 1].weightKg)))
    ).toBe(true)

    await expect(JSON.stringify(cases) + "\n").toMatchFileSnapshot("engine-parity/last_time.json")
  })
})
