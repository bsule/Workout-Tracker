import { describe, it, expect } from "vitest"
import { buildCsv, buildJson, timestampedExportName } from "@lift/core/export"
import { blankSnapshot, exercise, workout, we, set } from "./helpers/build"

function sample() {
  const snap = blankSnapshot()
  snap.exercises = [exercise(100, "Bench, Press", "chest")] // comma to test escaping
  snap.workouts = [workout(1, "2026-01-05", "Gym A", "done")]
  snap.workout_exercises = [we(10, 1, 100, 0)]
  snap.sets = [
    set(1000, 10, { weight: 100, reps: 5, order: 0, is_pr: true }),
    set(1001, 10, { weight: 60, reps: 5, order: 1, is_planned: true }), // excluded
  ]
  snap.gyms = [{ id: 1, name: "Gym A" }]
  return snap
}

describe("buildCsv", () => {
  it("emits a header plus one row per logged (non-planned) set", () => {
    const lines = buildCsv(sample()).trim().split("\n")
    expect(lines[0]).toContain("date,exercise,category,kind")
    expect(lines).toHaveLength(2) // header + 1 logged set
  })

  it("escapes commas in field values", () => {
    const csv = buildCsv(sample())
    expect(csv).toContain('"Bench, Press"')
  })

  it("renders booleans as 1/0", () => {
    const [header, row] = buildCsv(sample()).replace('"Bench, Press"', "Bench").trim().split("\n")
    expect(row.split(",")[header.split(",").indexOf("is_pr")]).toBe("1")
  })

  it("writes whole numbers in full", () => {
    const snap = sample()
    snap.exercises[0].name = "Bench"
    snap.sets = [100, 60, 0, 62.5, 1000].map((weight, i) =>
      set(1000 + i, 10, { weight, reps: 10, order: i })
    )
    const [header, ...rows] = buildCsv(snap).trim().split("\n").map((l) => l.split(","))
    const column = (name: string) => rows.map((r) => r[header.indexOf(name)])
    expect(column("weight_kg")).toEqual(["100", "60", "0", "62.5", "1000"])
    expect(column("reps")).toEqual(["10", "10", "10", "10", "10"])
  })

  it("writes the day's note into the workout_notes column", () => {
    const snap = sample()
    snap.day_notes = [{ date: "2026-01-05", text: "felt strong" }]
    const row = buildCsv(snap).trim().split("\n")[1]
    expect(row.endsWith(",felt strong")).toBe(true)
  })
})

describe("buildJson", () => {
  it("produces a versioned snapshot payload with nested workouts", () => {
    const json = JSON.parse(buildJson(sample(), "tester"))
    expect(json.version).toBe(2)
    expect(json.weight_unit).toBe("kg")
    expect(json.user.username).toBe("tester")
    expect(json.workouts).toHaveLength(1)
    expect(json.workouts[0].exercises[0].exercise.name).toBe("Bench, Press")
  })

  it("excludes planned sets from the export", () => {
    const json = JSON.parse(buildJson(sample()))
    const sets = json.workouts[0].exercises[0].sets
    expect(sets).toHaveLength(1)
    expect(sets[0].weight_kg).toBe(100)
  })

  it("lists custom exercises and saved gyms", () => {
    const json = JSON.parse(buildJson(sample()))
    expect(json.custom_exercises.map((e: { name: string }) => e.name)).toContain(
      "Bench, Press"
    )
    expect(json.saved_gyms).toContain("Gym A")
  })

  it("exports day notes, including dates with no workout", () => {
    const snap = sample()
    snap.day_notes = [
      { date: "2026-01-05", text: "felt strong" },
      { date: "2026-01-06", text: "rest day" },
    ]
    const json = JSON.parse(buildJson(snap))
    expect(json.day_notes).toEqual([
      { date: "2026-01-05", text: "felt strong" },
      { date: "2026-01-06", text: "rest day" },
    ])
    // v2: the day note lives only in day_notes. workouts[].notes is the
    // per-session note, which this snapshot doesn't set.
    expect(json.workouts[0].notes).toBe("")
  })

  it("keeps the workout note separate from the day note", () => {
    const snap = sample()
    snap.day_notes = [{ date: "2026-01-05", text: "slept badly" }]
    snap.workouts[0].notes = "dropped to 3x5"
    const json = JSON.parse(buildJson(snap))
    expect(json.day_notes).toEqual([{ date: "2026-01-05", text: "slept badly" }])
    expect(json.workouts[0].notes).toBe("dropped to 3x5")
  })

  it("joins both notes into the single FitNotes CSV notes column", () => {
    const snap = sample()
    snap.day_notes = [{ date: "2026-01-05", text: "slept badly" }]
    snap.workouts[0].notes = "dropped to 3x5"
    const line = buildCsv(snap).split("\n")[1]
    expect(line).toContain("slept badly")
    expect(line).toContain("dropped to 3x5")
  })
})

describe("timestampedExportName", () => {
  it("builds a dated filename with the right extension", () => {
    // Down to the second, so two exports in a minute get two names.
    expect(timestampedExportName("csv")).toMatch(/^lift-export-\d{8}-\d{6}\.csv$/)
    expect(timestampedExportName("json")).toMatch(/^lift-export-\d{8}-\d{6}\.json$/)
  })
})
