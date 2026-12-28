/**
 * Local CSV/JSON exporters that read directly from a Snapshot. Pure functions —
 * no DOM, no filesystem — so the same code runs in both web (download via Blob)
 * and React Native (write via expo-file-system) hosts.
 */

import type { Snapshot } from "../store/schema"
import { SEED_EXERCISES } from "../store/seed"

const CSV_HEADERS = [
  "date",
  "exercise",
  "category",
  "kind",
  "weight_kg",
  "reps",
  "distance_m",
  "distance_unit",
  "time_seconds",
  "is_pr",
  "was_pr",
  "note",
  "gym",
  "workout_notes",
] as const

/** Every exercise a set can point at: saved rows first, then built-ins,
 *  which live in SEED_EXERCISES unless the user has edited them. */
export function exerciseLookup(snap: Snapshot) {
  const map = new Map<number, { name: string; category: string; kind: string }>()
  for (const e of snap.exercises) {
    map.set(e.id, { name: e.name, category: e.category, kind: e.kind })
  }
  for (const s of SEED_EXERCISES) {
    if (!map.has(s.id)) {
      map.set(s.id, {
        name: s.name,
        category: s.category,
        kind: s.category === "cardio" ? "distance_time" : "weight_reps",
      })
    }
  }
  return map
}

function escapeCsv(v: string): string {
  if (v.includes('"') || v.includes(",") || v.includes("\n") || v.includes("\r")) {
    return `"${v.replace(/"/g, '""')}"`
  }
  return v
}

function csvCell(v: unknown): string {
  if (v == null) return ""
  if (typeof v === "boolean") return v ? "1" : "0"
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return ""
    // Number() already drops trailing zeros after the decimal point.
    return String(Number(v.toFixed(6)))
  }
  return escapeCsv(String(v).replace(/[\r\n]/g, " "))
}

function dayNoteFor(snap: Snapshot, date: string): string {
  return snap.day_notes?.find((n) => n.date === date)?.text ?? ""
}

/** FitNotes has one Notes field per workout, but we keep two (the day note
 *  and the session note). Join them so neither is lost on export. */
export function combinedNoteFor(
  snap: Snapshot,
  w: { date: string; notes?: string }
): string {
  const day = dayNoteFor(snap, w.date).trim()
  const session = (w.notes ?? "").trim()
  if (day && session && day !== session) return `${day}\n${session}`
  return day || session
}

export function buildCsv(snap: Snapshot): string {
  const exMap = exerciseLookup(snap)

  const workoutsById = new Map(snap.workouts.map((w) => [w.id, w]))
  const wesById = new Map(snap.workout_exercises.map((we) => [we.id, we]))

  const sets = snap.sets
    .filter((s) => !s.is_planned)
    .map((s) => {
      const we = wesById.get(s.workout_exercise_id)
      const w = we ? workoutsById.get(we.workout_id) : undefined
      return { s, we, w }
    })
    .filter(
      (row): row is { s: typeof row.s; we: NonNullable<typeof row.we>; w: NonNullable<typeof row.w> } =>
        row.we != null && row.w != null
    )
    .sort((a, b) => {
      if (a.w.date !== b.w.date) return a.w.date < b.w.date ? -1 : 1
      if (a.we.order !== b.we.order) return a.we.order - b.we.order
      if (a.s.order !== b.s.order) return a.s.order - b.s.order
      return a.s.id - b.s.id
    })

  const lines: string[] = [CSV_HEADERS.join(",")]
  for (const { s, we, w } of sets) {
    const ex = exMap.get(we.exercise_id) ?? {
      name: `#${we.exercise_id}`,
      category: "",
      kind: "weight_reps",
    }
    lines.push(
      [
        w.date,
        escapeCsv(ex.name),
        escapeCsv(ex.category),
        ex.kind,
        csvCell(s.weight),
        csvCell(s.reps),
        csvCell(s.distance_m),
        s.distance_unit_display || "",
        csvCell(s.time_seconds),
        csvCell(s.is_pr),
        csvCell(s.was_pr),
        csvCell(s.note),
        escapeCsv(w.gym || ""),
        csvCell(combinedNoteFor(snap, w)),
      ].join(",")
    )
  }
  return lines.join("\n") + "\n"
}

export function buildJson(snap: Snapshot, username = ""): string {
  const exMap = exerciseLookup(snap)
  const wesByWorkout = new Map<number, typeof snap.workout_exercises>()
  for (const we of snap.workout_exercises) {
    const arr = wesByWorkout.get(we.workout_id) ?? []
    arr.push(we)
    wesByWorkout.set(we.workout_id, arr)
  }
  // Planned sets go in their own `planned_sets` field, never in `sets`: an
  // older importer ignores the new field, so it cannot log them by mistake.
  const setsByWe = new Map<number, typeof snap.sets>()
  const plannedByWe = new Map<number, typeof snap.sets>()
  for (const s of snap.sets) {
    const byWe = s.is_planned ? plannedByWe : setsByWe
    const arr = byWe.get(s.workout_exercise_id) ?? []
    arr.push(s)
    byWe.set(s.workout_exercise_id, arr)
  }

  const workouts = [...snap.workouts]
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id))
    .map((w) => ({
      id: w.id,
      date: w.date,
      // Older files have none; the importer then derives it from the times.
      status: w.status,
      started_at: w.started_at,
      finished_at: w.finished_at,
      gym: w.gym,
      notes: w.notes,
      exercises: (wesByWorkout.get(w.id) ?? [])
        .slice()
        .sort((a, b) => a.order - b.order || a.id - b.id)
        .map((we) => {
          const ex = exMap.get(we.exercise_id)
          const planned = (plannedByWe.get(we.id) ?? [])
            .slice()
            .sort((a, b) => a.order - b.order || a.id - b.id)
            .map((s) => ({
              weight_kg: s.weight,
              reps: s.reps,
              distance_m: s.distance_m,
              distance_unit_display: s.distance_unit_display,
              time_seconds: s.time_seconds,
              note: s.note,
              order: s.order,
              created_at: s.created_at,
            }))
          return {
            order: we.order,
            note: we.note ?? "",
            exercise: {
              name: ex?.name ?? `#${we.exercise_id}`,
              category: ex?.category ?? "",
              kind: ex?.kind ?? "weight_reps",
              is_custom: snap.exercises.some((e) => e.id === we.exercise_id),
            },
            sets: (setsByWe.get(we.id) ?? [])
              .slice()
              .sort((a, b) => a.order - b.order || a.id - b.id)
              .map((s) => ({
                weight_kg: s.weight,
                reps: s.reps,
                distance_m: s.distance_m,
                distance_unit_display: s.distance_unit_display,
                time_seconds: s.time_seconds,
                is_pr: s.is_pr,
                was_pr: s.was_pr,
                note: s.note,
                order: s.order,
                created_at: s.created_at,
              })),
            ...(planned.length ? { planned_sets: planned } : {}),
          }
        }),
    }))

  // A deleted custom exercise carries is_deleted so the importer keeps it
  // deleted. An older importer ignores the flag and restores it as before.
  const customExercises = snap.exercises
    .filter((e) => e.is_custom)
    .map((e) => ({
      name: e.name,
      category: e.category,
      kind: e.kind,
      ...(e.is_deleted ? { is_deleted: true } : {}),
    }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))

  const savedGyms = snap.gyms.map((g) => g.name).sort()

  const dayNotes = [...(snap.day_notes ?? [])]
    .filter((n) => n.text.trim())
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map((n) => ({ date: n.date, text: n.text }))

  const payload = {
    // v2: `workouts[].notes` is the per-session note only. In v1 it carried
    // the day note, so the importer reads it differently per version. Later
    // additions are optional fields an older v2 importer ignores
    // (`workouts[].status`, `exercises[].planned_sets`,
    // `custom_exercises[].is_deleted`), so they need no version bump.
    version: 2,
    exported_at: new Date().toISOString(),
    weight_unit: "kg",
    user: { username },
    custom_exercises: customExercises,
    saved_gyms: savedGyms,
    day_notes: dayNotes,
    workouts,
  }
  return JSON.stringify(payload, null, 2)
}

export function fileTimestamp(): string {
  return new Date()
    .toISOString()
    .replace(/[-:.]/g, "")
    .replace("T", "-")
    .slice(0, 15)
}

export function timestampedExportName(format: "csv" | "json"): string {
  return `lift-export-${fileTimestamp()}.${format}`
}
