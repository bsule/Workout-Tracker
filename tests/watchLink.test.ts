/**
 * The phone side of the Apple Watch app (mobile/src/watch): what the watch is
 * shown, and saving what it sends exactly once.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { deriveCategoryStyles, stateFromEntries } from "@lift/core/categoryStyles"
import type { TimerMark } from "@lift/core/restTimer"
import { toKg } from "@lift/core/units"
import { applyWatchEntry, parseWatchEntry, type WatchEntry } from "../mobile/src/watch/entries"
import { COMMIT_DELAY_MS, createWatchLink, type WatchSession } from "../mobile/src/watch/link"
import { buildWatchState, watchDate, watchTimer } from "../mobile/src/watch/state"
import { darkColors, lightColors } from "../mobile/src/theme/themeColors"

const DATE = "2027-01-01"
const T0 = Date.UTC(2027, 0, 1, 18, 0, 0)
const iso = (ms: number) => new Date(ms).toISOString()
const bench = { id: 1, name: "Bench", category: "chest", kind: "weight_reps", is_custom: false, last_performed_days_ago: 3 }

let nextId = 100
function row(at: number, weight: number, reps: number, planned = false): any {
  return { id: nextId++, weight, reps, is_planned: planned, created_at: iso(at), is_pr: false }
}
function workoutOf(sets: any[], over: object = {}): any {
  return { id: 5, date: DATE, status: "active", exercises: [{ id: 9, exercise: bench, sets, note: "" }], ...over }
}
const lastTime = (prefill: any, over: object = {}): any => ({ last: null, top: [], positions: [], prefill, ...over })
function change(kind: "edit" | "delete", over: object = {}): WatchEntry {
  const values = kind === "edit" ? { weight: 230, unit: "lb", reps: 4 } : {}
  return { id: kind, account: "7", kind, at: T0 + 50, date: DATE, exerciseId: 1, target: T0, setId: null, ...values, ...over } as WatchEntry
}
function setEntry(over: object = {}): WatchEntry {
  return {
    id: "a", account: "7", kind: "set", at: T0, date: DATE,
    exerciseId: 1, weight: 225, unit: "lb", reps: 5, ...over,
  } as WatchEntry
}

/** An engine holding one day. */
function fakeApi(initial: any = null) {
  const db = { workout: initial, calls: [] as string[], fail: false }
  const api = {
    getWorkoutByDate: async (d: string) => (d === DATE ? structuredClone(db.workout) : null),
    getExercise: async (id: number) => (id === 1 ? (bench as any) : null),
    startPlannedWorkout: async () => { db.calls.push("start"); db.workout.status = "active" },
    logPlannedSet: async (id: number, p: any) => {
      db.calls.push("planned")
      Object.assign(db.workout.exercises[0].sets.find((s: any) => s.id === id), p, { is_planned: false })
    },
    logSet: async (_d: string, _e: number, p: any) => {
      if (db.fail) throw new Error("disk full")
      db.calls.push("log")
      db.workout ??= workoutOf([])
      db.workout.exercises[0].sets.push(row(Date.parse(p.created_at), p.weight, p.reps))
    },
    listExercises: async () => [bench] as any,
    getSettings: async () => ({ weight_unit: "lb", first_day_of_week: 0 }) as any,
    getLastTime: async () => lastTime({ weight: toKg(185, "lb"), reps: 8 }),
    updateSet: async (id: number, p: any) => void Object.assign(db.workout.exercises[0].sets.find((s: any) => s.id === id), p),
    deleteSet: async (id: number) => {
      db.workout.exercises[0].sets = db.workout.exercises[0].sets.filter((s: any) => s.id !== id)
    },
  }
  return { db, api }
}
function fakeTimer(mark: TimerMark | null = null) {
  const calls: string[] = []
  return {
    calls,
    timer: {
      cutoffS: () => 360,
      getMark: () => mark,
      setLogged: (n: string, at: number) => void calls.push(`set ${n} ${at}`),
      reset: (n: string, _d: string, at: number) => void calls.push(`reset ${n} ${at}`),
      stop: (_d: string, at: number) => void calls.push(`stop ${at}`),
    },
  }
}

describe("applyWatchEntry", () => {
  it("saves a set in kg at the tap time and starts the rest timer", async () => {
    const { db, api } = fakeApi()
    const { timer, calls } = fakeTimer()
    expect(await applyWatchEntry(setEntry(), api, timer, () => T0 + 1000)).toBe("saved")
    const [s] = db.workout.exercises[0].sets
    expect(s.weight).toBeCloseTo(toKg(225, "lb"))
    expect(s.created_at).toBe(iso(T0))
    expect(calls).toEqual([`set Bench ${T0}`])
  })

  it("does nothing the second time, for a new and for a planned set", async () => {
    for (const start of [null, workoutOf([row(0, 100, 5, true), row(0, 100, 5, true)])]) {
      const { db, api } = fakeApi(start)
      const { timer } = fakeTimer()
      await applyWatchEntry(setEntry(), api, timer, () => T0)
      const after = structuredClone(db.workout)
      expect(await applyWatchEntry(setEntry(), api, timer, () => T0)).toBe("saved")
      expect(db.workout).toEqual(after)
    }
  })

  it("starts a planned workout and logs its next planned set in place", async () => {
    const { db, api } = fakeApi(workoutOf([row(0, 100, 5, true), row(0, 100, 5, true)], { status: "planned" }))
    await applyWatchEntry(setEntry(), api, fakeTimer().timer, () => T0)
    expect(db.calls).toEqual(["start", "planned"])
    expect(db.workout.exercises[0].sets.map((s: any) => s.is_planned)).toEqual([false, true])
  })

  it("leaves the timer alone for a set that arrives late or behind a newer one", async () => {
    const late = fakeTimer()
    await applyWatchEntry(setEntry(), fakeApi().api, late.timer, () => T0 + 400_000)
    const behind = fakeTimer()
    await applyWatchEntry(setEntry(), fakeApi(workoutOf([row(T0 + 5, 1, 1)])).api, behind.timer, () => T0 + 10)
    expect([late.calls, behind.calls]).toEqual([[], []])
  })

  it("rejects an exercise that is gone and a set with no reps", async () => {
    const { timer } = fakeTimer()
    expect(await applyWatchEntry(setEntry({ exerciseId: 99 }), fakeApi().api, timer, () => T0)).toBe("rejected")
    expect(await applyWatchEntry(setEntry({ reps: 0 }), fakeApi().api, timer, () => T0)).toBe("rejected")
  })

  it("applies a reset or stop unless something later took over", async () => {
    const reset = { id: "r", account: "7", kind: "reset", at: T0, date: DATE, name: "Bench" } as WatchEntry
    const a = fakeTimer()
    await applyWatchEntry(reset, fakeApi().api, a.timer, () => T0)
    await applyWatchEntry({ ...reset, kind: "stop" } as WatchEntry, fakeApi().api, a.timer, () => T0)
    expect(a.calls).toEqual([`reset Bench ${T0}`, `stop ${T0}`])
    const b = fakeTimer({ kind: "stop", atMs: T0 + 1, date: DATE })
    await applyWatchEntry(reset, fakeApi().api, b.timer, () => T0 + 2)
    expect(b.calls).toEqual([])
  })

  it("edits and deletes the set that was tapped, and nothing when it runs again", async () => {
    const { db, api } = fakeApi(workoutOf([row(T0 - 9, 100, 5), row(T0, 100, 5), row(0, 90, 5, true)]))
    const { timer } = fakeTimer()
    const run = (e: WatchEntry) => applyWatchEntry(e, api, timer, () => T0 + 100)
    const id = db.workout.exercises[0].sets[1].id
    expect(await run(change("edit", { setId: id }))).toBe("saved")
    expect(db.workout.exercises[0].sets[1]).toMatchObject({ id, weight: toKg(230, "lb"), reps: 4, created_at: iso(T0) })
    expect(await run(change("delete", { setId: id }))).toBe("saved")
    expect(await run(change("delete", { setId: id }))).toBe("saved")
    expect(db.workout.exercises[0].sets.map((s: any) => s.weight)).toEqual([100, 90])
    expect(await run(change("edit", { setId: id }))).toBe("rejected")
  })

  it("keeps the stored weight when an edit changes only the reps", async () => {
    const { db, api } = fakeApi(workoutOf([row(T0, 100, 5)]))
    await applyWatchEntry(change("edit", { weight: 220.5, reps: 6 }), api, fakeTimer().timer, () => T0 + 100)
    expect(db.workout.exercises[0].sets[0]).toMatchObject({ weight: 100, reps: 6 })
  })

  it("tells imported sets that share a time apart by id, or leaves them alone", async () => {
    const { db, api } = fakeApi(workoutOf([row(T0, 100, 5), row(T0, 110, 5)]))
    const run = (setId: number) => applyWatchEntry(change("delete", { setId }), api, fakeTimer().timer, () => T0 + 100)
    await run(-1)
    expect(db.workout.exercises[0].sets).toHaveLength(2)
    await run(db.workout.exercises[0].sets[1].id)
    expect(db.workout.exercises[0].sets.map((s: any) => s.weight)).toEqual([100])
  })

  it("parses only entries it understands", () => {
    expect(parseWatchEntry(JSON.stringify(setEntry()))).toEqual(setEntry())
    for (const e of [change("edit", { setId: 4 }), change("delete")]) expect(parseWatchEntry(JSON.stringify(e))).toEqual(e)
    expect(parseWatchEntry(JSON.stringify(change("delete", { target: undefined })))).toBeNull()
    for (const bad of ["", "null", "{}", JSON.stringify(setEntry({ unit: "stone" })), JSON.stringify(setEntry({ date: "today" }))]) {
      expect(parseWatchEntry(bad)).toBeNull()
    }
  })
})

describe("watch state", () => {
  const base = {
    account: "7", now: T0, date: DATE, workout: null, exercises: [bench] as any,
    lastTimes: new Map(), settings: { weight_unit: "lb", first_day_of_week: 0 } as any,
    mark: null, theme: "dark" as const, categories: deriveCategoryStyles(stateFromEntries({})), rejected: [],
  }

  it("uses the app's theme and the user's category colors", () => {
    const categories = deriveCategoryStyles(stateFromEntries({ chest: { color: "#123456", label: "Pecs" } }))
    const light = buildWatchState({ ...base, theme: "light", categories })
    expect(light.theme).toMatchObject({ light: true, background: lightColors.background, secondary: lightColors.secondary })
    expect(light.categories.find((c) => c.id === "chest")).toEqual({ id: "chest", label: "Pecs", color: "#123456" })
    expect(light.categories.find((c) => c.id === "back")!.color).toBe(lightColors.cat.back)
    expect(buildWatchState(base).theme.background).toBe(darkColors.background)
  })

  it("sends the weight step set for the unit in use", () => {
    const step = (settings: object) =>
      buildWatchState({ ...base, settings: { ...base.settings, ...settings } }).step
    const own = { weight_step_lb: 2.5, weight_step_kg: 1.25 }
    expect(step({ weight_unit: "lb" })).toBe(5)
    expect(step({ weight_unit: "lb", ...own })).toBe(2.5)
    expect(step({ weight_unit: "kg", ...own })).toBe(1.25)
  })

  it("sends the phone's own starting values for an exercise with no history", () => {
    const state = buildWatchState(base)
    expect(state.library[0].form).toBeNull()
    expect(state.defaults).toEqual({ lift: { weight: 0, reps: 8 }, cardio: { weight: 20, reps: 5 } })
  })

  it("seeds the form like the phone: planned, then last set, then last session", () => {
    const form = (sets: any[], prefill: any = null) =>
      buildWatchState({ ...base, workout: workoutOf(sets), lastTimes: new Map([[1, lastTime(prefill)]]) }).exercises[0].form
    const last = row(T0, toKg(205, "lb"), 6)
    expect(form([last, row(0, toKg(225, "lb"), 3, true)])).toEqual({ weight: 225, reps: 3 })
    expect(form([last])).toEqual({ weight: 205, reps: 6 })
    const fresh = buildWatchState({ ...base, lastTimes: new Map([[1, lastTime({ weight: toKg(185, "lb"), reps: 8 })]]) })
    expect(fresh.library[0].form).toEqual({ weight: 185, reps: 8 })
  })

  it("sends last time and the top weights in the display unit, and hides an emptied exercise", () => {
    const data = lastTime(null, {
      last: { date: "2026-12-28", sets: [{ id: 1, weight: toKg(185, "lb"), reps: 8 }] },
      top: [{ weightKg: toKg(225, "lb"), reps: 3, date: "2026-12-01" }],
    })
    const state = buildWatchState({ ...base, workout: workoutOf([]), lastTimes: new Map([[1, data]]) })
    expect(state.library[0].history).toEqual({
      last: { date: "2026-12-28", sets: [{ weight: 185, reps: 8 }] },
      top: [{ weight: 225, reps: 3, date: "2026-12-01" }],
    })
    expect(state.exercises).toEqual([])
    expect(buildWatchState(base).library[0].history).toBeNull()
  })

  it("sends whole reps, which is all the watch can read", () => {
    const sets = [row(T0, 100, 7.5), row(0, 100, 8.4, true)]
    const data = new Map([[1, lastTime({ weight: 100, reps: 7.5 })]])
    const state = buildWatchState({ ...base, workout: workoutOf(sets), lastTimes: data })
    expect(state.exercises[0].sets.map((s) => s.reps)).toEqual([8, 8])
    expect(state.exercises[0].form.reps).toBe(8)
    expect(state.library[0].form!.reps).toBe(8)
  })

  it("keeps a workout that crosses midnight on its day", () => {
    const old = workoutOf([row(T0, 1, 1)])
    const next = "2027-01-02"
    expect(watchDate(next, T0 + 3_600_000, null, old)).toBe(DATE)
    expect(watchDate(next, T0 + 5 * 3_600_000, null, old)).toBe(next)
    expect(watchDate(next, T0 + 3_600_000, workoutOf([row(T0 + 1, 1, 1)]), old)).toBe(next)
  })

  it("follows the newest set, a reset or stop, and the cutoff", () => {
    const w = workoutOf([row(T0, 1, 1)])
    expect(watchTimer(w, DATE, null, 360, T0 + 1)).toEqual({ name: "Bench", startedAt: T0, endsAt: T0 + 360_000 })
    expect(watchTimer(w, DATE, { kind: "stop", atMs: T0 + 1, date: DATE }, 360, T0 + 2)).toBeNull()
    expect(watchTimer(w, DATE, { kind: "reset", atMs: T0 + 9, date: DATE }, 360, T0 + 10)?.startedAt).toBe(T0 + 9)
    expect(watchTimer(w, DATE, null, 360, T0 + 360_000)).toBeNull()
  })
})

describe("createWatchLink", () => {
  beforeEach(() => void vi.useFakeTimers({ now: T0 }))
  afterEach(() => void vi.useRealTimers())

  function setup(initial: any = null) {
    const engine = fakeApi(initial)
    const box = { entries: [] as { id: string; json: string }[], sent: [] as { state: any; urgent: boolean }[], active: true }
    const runs: string[] = []
    const warn = vi.fn()
    const link = createWatchLink({
      native: {
        isActive: () => box.active,
        pending: () => [...box.entries],
        acknowledge: (ids) => { box.entries = box.entries.filter((e) => !ids.includes(e.id)) },
        publish: (json, urgent) => void box.sent.push({ state: JSON.parse(json), urgent }),
        started: () => void runs.push("started"),
        finished: () => void runs.push("finished"),
      },
      timer: fakeTimer().timer,
      theme: async () => "dark",
      categories: async () => deriveCategoryStyles(stateFromEntries({})),
      today: () => DATE,
      now: () => Date.now(),
      warn,
    })
    const session: WatchSession = { account: "7", api: engine.api }
    const push = (e: WatchEntry) => box.entries.push({ id: e.id, json: JSON.stringify(e) })
    return { ...engine, box, link, session, push, warn, runs }
  }

  it("saves sets that came while the app was closed, then sends a state that has them", async () => {
    const t = setup()
    t.push(setEntry())
    await t.link.bind(t.session)
    expect(t.box.entries).toEqual([])
    expect(t.box.sent).toHaveLength(1)
    expect(t.box.sent[0].state.exercises[0].sets).toMatchObject([{ weight: 225, reps: 5, at: T0 }])
  })

  it("marks where each run starts, so the phone stays awake for what came after", async () => {
    const t = setup()
    await t.link.received()
    await t.link.bind(t.session)
    t.push(setEntry())
    await t.link.received()
    expect(t.runs).toEqual(["started", "finished", "started", "finished", "started", "finished"])
  })

  it("holds another account's sets", async () => {
    const t = setup()
    t.push(setEntry({ account: "8" }))
    await t.link.bind(t.session)
    expect(t.db.workout).toBeNull()
    expect(t.box.entries).toHaveLength(1)
  })

  it("coalesces requests waiting for the same sync pass", async () => {
    const t = setup()
    const read = vi.spyOn(t.api, "getLastTime")
    await t.link.bind(t.session)
    read.mockClear()
    t.push(setEntry())
    await Promise.all([t.link.received(), t.link.received()])
    expect(read).toHaveBeenCalledTimes(1)
    expect(t.db.calls).toEqual(["log"])
    expect(t.box.sent).toHaveLength(2)
  })

  it("resends a saved entry's acknowledgment without rereading history", async () => {
    const t = setup()
    const read = vi.spyOn(t.api, "getLastTime")
    t.push(setEntry())
    await t.link.bind(t.session)
    read.mockClear()
    await t.link.received(true)
    expect(read).not.toHaveBeenCalled()
    expect(t.box.sent[1].state).toEqual(t.box.sent[0].state)
    expect(t.box.sent[1].urgent).toBe(false)
  })

  it("rebuilds the state if a save succeeded but its snapshot failed", async () => {
    const t = setup()
    const read = vi.spyOn(t.api, "getLastTime")
    await t.link.bind(t.session)
    read.mockRejectedValueOnce(new Error("history unavailable"))
    t.push(setEntry())
    await t.link.received()
    expect(t.box.entries).toEqual([])
    expect(t.box.sent).toHaveLength(1)
    await t.link.received(true)
    expect(t.box.sent[1].state.exercises[0].sets).toMatchObject([{ at: T0 }])
  })

  it("keeps an entry, and the ones after it, when the engine fails", async () => {
    const t = setup()
    t.db.fail = true
    t.push(setEntry())
    t.push(setEntry({ id: "b", at: T0 + 1 }))
    await t.link.bind(t.session)
    expect(t.box.entries.map((e) => e.id)).toEqual(["a", "b"])
    expect(t.warn).toHaveBeenCalledTimes(1)
    t.db.fail = false
    await t.link.received()
    expect(t.db.workout.exercises[0].sets.map((s: any) => s.created_at)).toEqual([iso(T0), iso(T0 + 1)])
  })

  it("holds a change until its set arrives, and applies both in the order they were tapped", async () => {
    const t = setup()
    t.push(change("edit"))
    await t.link.bind(t.session)
    expect(t.box.entries).toHaveLength(1)
    t.push(change("delete", { id: "d", at: T0 + 60, target: T0 + 1 }))
    t.push(setEntry())
    t.push(setEntry({ id: "b", at: T0 + 1 }))
    await t.link.received()
    expect(t.box.entries).toEqual([])
    expect(t.db.workout.exercises[0].sets).toMatchObject([{ weight: toKg(230, "lb"), reps: 4 }])
  })

  it("reports a set it can never save", async () => {
    const t = setup()
    t.push(setEntry({ exerciseId: 99 }))
    await t.link.bind(t.session)
    expect(t.box.entries).toEqual([])
    expect(t.box.sent[0].state.rejected).toEqual(["a"])
  })

  it("sends one state for a burst of edits, none when nothing changed, and wakes the face for a new set", async () => {
    const t = setup()
    await t.link.bind(t.session)
    t.link.changed()
    await vi.advanceTimersByTimeAsync(COMMIT_DELAY_MS + 1)
    expect(t.box.sent).toHaveLength(1)
    await t.api.logSet(DATE, 1, { weight: 100, reps: 5, created_at: iso(T0) })
    t.link.changed()
    t.link.changed()
    await vi.advanceTimersByTimeAsync(COMMIT_DELAY_MS + 1)
    expect(t.box.sent).toHaveLength(2)
    expect(t.box.sent[1].urgent).toBe(true)
  })

  it("follows an edit to an older day", async () => {
    const t = setup()
    await t.link.bind(t.session)
    expect(t.box.sent[0].state.library[0].form).toEqual({ weight: 185, reps: 8 })
    t.api.getLastTime = async () => lastTime({ weight: toKg(190, "lb"), reps: 8 })
    t.link.changed()
    await vi.advanceTimersByTimeAsync(COMMIT_DELAY_MS + 1)
    expect(t.box.sent[1].state.library[0].form).toEqual({ weight: 190, reps: 8 })
  })

  it("empties the watch on sign-out, but not on a cold start before the user is known", async () => {
    const t = setup()
    await t.link.bind(null)
    expect(t.box.sent).toEqual([])
    await t.link.bind(t.session)
    await t.link.bind(null)
    expect(t.box.sent.at(-1)!.state).toMatchObject({ account: null, exercises: [], library: [] })
  })

  it("does no reads with no watch", async () => {
    const t = setup()
    t.box.active = false
    const read = vi.spyOn(t.api, "listExercises")
    await t.link.bind(t.session)
    expect(read).not.toHaveBeenCalled()
  })
})
