import { describe, expect, it } from "vitest"
import { FITNOTES_HEADERS, importFitnotesCsv, importSnapshotJson } from "@lift/core/import"
import { recomputeAllPrs } from "@lift/core/store/mutations"
import { recomputePrsForExercise, recomputePrsForExercises } from "@lift/core/store/prs"
import type { SetRow, Snapshot } from "@lift/core/store/schema"
import { installMemoryStorage, loadSnapshot, currentSnapshot } from "./helpers/store"
import { blankSnapshot, exercise, workout, we, set } from "./helpers/build"

// The importers and the multi-exercise PR pass group rows once instead of
// scanning the snapshot per row. The references here are the plain scans.

function rng(seed: number) {
  let x = seed
  const next = (n: number) => {
    x = (x * 48271) % 2147483647
    return x % n
  }
  return { next, pick: <T>(a: T[]) => a[next(a.length)], chance: (p: number) => next(100) < p }
}

const NAMES = ["Zercher Squat", "Spoto Press", "Meadows Row"]
const DATES = ["2024-01-01", "2024-01-02", "2024-01-03", "2024-01-04"]
const GYMS = ["", "Golds", "golds", "Barn"]

/** A device with planned sets, sometimes two rows of one exercise in a day. */
function device(r: ReturnType<typeof rng>): Snapshot {
  const snap = blankSnapshot()
  snap.exercises = NAMES.map((n, i) => exercise(5001 + i, n))
  let weId = 1_000_000
  let setId = 2_000_000
  for (const [d, date] of DATES.entries()) {
    if (!r.chance(65)) continue
    const w = workout(3_000_000 + d, date, r.pick(GYMS))
    snap.workouts.push(w)
    for (let e = r.next(4); e > 0; e--) {
      const row = we(weId++, w.id, 5001 + r.next(3), r.next(3))
      snap.workout_exercises.push(row)
      for (let k = r.next(4); k > 0; k--) {
        snap.sets.push(
          set(setId++, row.id, {
            weight: 20 * (1 + r.next(3)),
            reps: 5 + r.next(2),
            order: r.next(5),
            is_planned: r.chance(25),
          })
        )
      }
    }
  }
  return snap
}

/** One set or exercise row as the references describe it. */
type Row = { we: RefWe; order: number; weight: number; reps: number; planned: boolean; device: boolean }
type RefWe = { date: string; name: string; order: number }

function reference(snap: Snapshot) {
  const names = new Map(snap.exercises.map((e) => [e.id, e.name]))
  const dates = new Map(snap.workouts.map((w) => [w.id, w.date]))
  const byId = new Map(
    snap.workout_exercises.map((x) => [
      x.id,
      { date: dates.get(x.workout_id)!, name: names.get(x.exercise_id)!, order: x.order },
    ])
  )
  const rows: Row[] = snap.sets.map((s) => ({
    we: byId.get(s.workout_exercise_id)!,
    order: s.order,
    weight: s.weight!,
    reps: s.reps!,
    planned: s.is_planned,
    device: true,
  }))
  return { wes: [...byId.values()], rows }
}

/** What the store holds, in the same shape and in array order. */
function actual() {
  const { wes, rows } = reference(currentSnapshot())
  return { wes, sets: rows.map(shape) }
}

function shape(s: Row) {
  return [s.we.date, s.we.name, s.we.order, s.order, s.weight, s.reps, s.planned]
}

function findWe(wes: RefWe[], date: string, name: string) {
  return wes.findLast((x) => x.date === date && x.name === name)
}

/** Takes one device set of the same value that no file set has matched yet. */
function matchDevice(rows: Row[], used: Set<Row>, we: RefWe, planned: boolean, w: number, reps: number) {
  const hit = rows.find(
    (x) => x.device && !used.has(x) && x.we === we && x.planned === planned && x.weight === w && x.reps === reps
  )
  if (hit) used.add(hit)
  return !!hit
}

const highest = (rows: Row[]) => rows.reduce((m, x) => Math.max(m, x.order), -1)

type FileSet = { weight_kg: number; reps: number; order?: number }
type FileWorkout = {
  date: string
  gym: string
  exercises: { exercise: { name: string }; order?: number; sets: FileSet[]; planned_sets: FileSet[] }[]
}

function jsonFile(r: ReturnType<typeof rng>): FileWorkout[] {
  const sets = () =>
    Array.from({ length: r.next(4) }, () => ({
      weight_kg: 20 * (1 + r.next(3)),
      reps: 5 + r.next(2),
      ...(r.chance(70) ? { order: r.next(5) } : {}),
    }))
  return Array.from({ length: 1 + r.next(6) }, () => ({
    date: r.pick(DATES),
    gym: r.pick(GYMS),
    exercises: Array.from({ length: r.next(4) }, () => ({
      exercise: { name: r.pick(NAMES) },
      ...(r.chance(40) ? { order: r.next(3) } : {}),
      sets: sets(),
      planned_sets: r.chance(40) ? sets() : [],
    })),
  }))
}

/** The JSON importer's placement rules, written as scans over every row. */
function referenceJson(snap: Snapshot, file: FileWorkout[], mode: "merge" | "replace") {
  const { wes, rows } = mode === "merge" ? reference(snap) : { wes: [], rows: [] }
  const gymOnDevice = new Map(
    mode === "merge" ? snap.workouts.map((w) => [w.date, w.gym.toLowerCase()]) : []
  )
  const used = new Set<Row>()
  const usedPlanned = new Set<Row>()
  const seen = new Set<RefWe>()
  for (const w of file) {
    const sameSession = gymOnDevice.get(w.date) === w.gym.toLowerCase()
    for (const entry of w.exercises) {
      const name = entry.exercise.name
      let target = findWe(wes, w.date, name)
      if (!target) {
        target = { date: w.date, name, order: entry.order ?? wes.filter((x) => x.date === w.date).length }
        wes.push(target)
      }
      const we = target
      const here = () => rows.filter((x) => x.we === we)
      const logged = () => here().filter((x) => !x.planned)
      const append = !sameSession && (seen.has(we) || logged().some((x) => x.device))
      seen.add(we)
      const push = (s: FileSet, order: number, planned: boolean) =>
        rows.push({ we, order, weight: s.weight_kg, reps: s.reps, planned, device: false })
      for (const s of entry.sets) {
        if (!append) {
          const order = s.order ?? logged().length
          if (mode === "merge" && logged().some((x) => x.order === order)) continue
          push(s, order, false)
        } else {
          if (matchDevice(rows, used, we, false, s.weight_kg, s.reps)) continue
          push(s, highest(here()) + 1, false)
        }
      }
      for (const s of entry.planned_sets) {
        let order: number
        if (!append && s.order !== undefined) {
          order = s.order
          if (here().some((x) => x.device && x.order === order)) continue
          if (here().some((x) => !x.device && x.order === order)) order = highest(here()) + 1
        } else {
          if (matchDevice(rows, usedPlanned, we, true, s.weight_kg, s.reps)) continue
          order = highest(here()) + 1
        }
        push(s, order, true)
      }
    }
  }
  return { wes, sets: rows.map(shape) }
}

type CsvRow = { date: string; name: string; weight: number; reps: number }

function referenceCsv(snap: Snapshot, file: CsvRow[], mode: "merge" | "replace") {
  const { wes, rows } = mode === "merge" ? reference(snap) : { wes: [], rows: [] }
  const used = new Set<Row>()
  for (const f of file) {
    let we = findWe(wes, f.date, f.name)
    if (!we) {
      we = { date: f.date, name: f.name, order: wes.filter((x) => x.date === f.date).length }
      wes.push(we)
    }
    if (matchDevice(rows, used, we, false, f.weight, f.reps)) continue
    const order = highest(rows.filter((x) => x.we === we)) + 1
    rows.push({ we, order, weight: f.weight, reps: f.reps, planned: false, device: false })
  }
  return { wes, sets: rows.map(shape) }
}

describe("importer row lookups match plain scans", () => {
  for (const mode of ["merge", "replace"] as const) {
    it(`JSON ${mode}`, async () => {
      for (let seed = 1; seed <= 400; seed++) {
        const r = rng(seed)
        const snap = device(r)
        const file = jsonFile(r)
        installMemoryStorage()
        loadSnapshot(snap)
        const text = JSON.stringify({ version: 2, custom_exercises: [], workouts: file })
        await importSnapshotJson(text, { mode })
        expect(actual(), `seed ${seed}`).toEqual(referenceJson(snap, file, mode))
      }
    })

    it(`FitNotes CSV ${mode}`, async () => {
      for (let seed = 1; seed <= 400; seed++) {
        const r = rng(seed)
        const snap = device(r)
        const file = Array.from({ length: 1 + r.next(20) }, () => ({
          date: r.pick(DATES),
          name: r.pick(NAMES),
          weight: 20 * (1 + r.next(3)),
          reps: 5 + r.next(2),
        }))
        installMemoryStorage()
        loadSnapshot(snap)
        const lines = file.map((f) => `${f.date},${f.name},Legs,${f.weight},,${f.reps},,,,,wr`)
        await importFitnotesCsv([FITNOTES_HEADERS.join(","), ...lines].join("\n"), { mode })
        expect(actual(), `seed ${seed}`).toEqual(referenceCsv(snap, file, mode))
      }
    })
  }
})

/** Stale flags everywhere, a cardio exercise, an exercise with no row (a
 *  built-in), sets with no exercise row and exercise rows with no workout. */
function messy(seed: number): Snapshot {
  const r = rng(seed)
  const snap = blankSnapshot()
  snap.exercises = [exercise(1, "A"), exercise(2, "B"), exercise(3, "C", "cardio", "distance_time")]
  snap.workouts = DATES.map((d, i) => workout(10 + i, d))
  snap.workout_exercises = Array.from({ length: 4 + r.next(12) }, (_, i) =>
    we(100 + i, r.chance(10) ? 99 : 10 + r.next(4), 1 + r.next(4), r.next(3))
  )
  snap.sets = Array.from({ length: r.next(60) }, (_, i) =>
    set(1000 + i, r.chance(8) ? 999 : r.pick(snap.workout_exercises).id, {
      weight: r.chance(10) ? null : 20 * (1 + r.next(4)),
      reps: r.chance(10) ? null : 1 + r.next(6),
      order: r.next(5),
      is_planned: r.chance(15),
      is_pr: r.chance(30),
      was_pr: r.chance(30),
      is_position_pr: r.chance(30),
      was_position_pr: r.chance(30),
      created_at: `2024-02-01T00:00:0${r.next(5)}.000Z`,
    })
  )
  return snap
}

/** The PR rules as pairwise comparisons, one exercise at a time. */
function referencePrs(snap: Snapshot, ids: number[]): SetRow[] {
  const out = snap.sets.slice()
  for (const id of new Set(ids)) {
    const ex = snap.exercises.find((e) => e.id === id)
    if (ex && ex.kind !== "weight_reps") continue
    const wes = new Map(snap.workout_exercises.filter((x) => x.exercise_id === id).map((x) => [x.id, x]))
    const mine = snap.sets.filter((s) => wes.has(s.workout_exercise_id))
    const counted = mine.filter((s) => !s.is_planned && s.weight != null && s.reps != null)
    const key = (s: SetRow) => {
      const x = wes.get(s.workout_exercise_id)!
      const date = snap.workouts.find((w) => w.id === x.workout_id)?.date ?? ""
      return [date, x.order, s.order, Date.parse(s.created_at), s.id]
    }
    const before = (a: SetRow, b: SetRow) => {
      const [ka, kb] = [key(a), key(b)]
      const i = ka.findIndex((v, n) => v !== kb[n])
      return i >= 0 && ka[i] < kb[i]
    }
    const covers = (a: SetRow, b: SetRow) => a.weight! >= b.weight! && a.reps! >= b.reps!
    const beats = (a: SetRow, b: SetRow) => covers(a, b) && (a.weight! > b.weight! || a.reps! > b.reps!)
    const position = (s: SetRow) =>
      counted.filter(
        (o) =>
          o.workout_exercise_id === s.workout_exercise_id &&
          (o.order < s.order || (o.order === s.order && o.id < s.id))
      ).length
    for (const s of mine) {
      const flags = { is_pr: false, was_pr: false, is_position_pr: false, was_position_pr: false }
      if (counted.includes(s)) {
        const others = counted.filter((o) => o !== s)
        const same = others.filter((o) => position(o) === position(s))
        const current = (pool: SetRow[]) =>
          !pool.some((o) => beats(o, s) || (covers(o, s) && before(o, s)))
        const earlier = (pool: SetRow[]) => !pool.some((o) => covers(o, s) && before(o, s))
        flags.is_pr = current(others)
        flags.was_pr = earlier(others)
        flags.is_position_pr = current(same)
        flags.was_position_pr = earlier(same)
      }
      const changed = (Object.keys(flags) as (keyof typeof flags)[]).some((k) => s[k] !== flags[k])
      if (changed) out[snap.sets.indexOf(s)] = { ...s, ...flags }
    }
  }
  return out
}

function expectSameRows(got: Snapshot, snap: Snapshot, want: SetRow[], seed: number) {
  expect(got.sets, `seed ${seed}`).toEqual(want)
  // A row whose flags did not change is the same object, in the same place.
  got.sets.forEach((s, i) => expect(s === snap.sets[i]).toBe(want[i] === snap.sets[i]))
}

describe("multi-exercise PR pass", () => {
  it("matches the pairwise rules for any set of exercises", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const snap = messy(seed)
      const ids = [1, 2, 3, 4, 1].filter((_, i) => (seed >> i) & 1)
      const got = recomputePrsForExercises(snap, ids)
      expectSameRows(got, snap, referencePrs(snap, ids), seed)
    }
  })

  it("recomputeAllPrs covers every exercise with a row", () => {
    for (let seed = 1; seed <= 100; seed++) {
      const snap = messy(seed)
      const ids = snap.workout_exercises.map((x) => x.exercise_id)
      installMemoryStorage()
      loadSnapshot(snap)
      expect(recomputeAllPrs().recomputed).toBe(new Set(ids).size)
      expectSameRows(currentSnapshot(), snap, referencePrs(snap, ids), seed)
    }
  })

  it("returns the same snapshot when no weight and reps exercise is asked for", () => {
    const snap = messy(1)
    expect(recomputePrsForExercises(snap, [])).toBe(snap)
    expect(recomputePrsForExercises(snap, [3, 3])).toBe(snap)
    expect(recomputePrsForExercise(snap, 3)).toBe(snap)
    expect(recomputePrsForExercise(snap, 1)).not.toBe(snap)
  })
})
