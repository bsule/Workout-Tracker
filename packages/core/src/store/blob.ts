import { gzipSync, gunzipSync } from "fflate"
import { SCHEMA_VERSION, type Snapshot } from "./schema"

type SnapshotEncoder = (snapshot: Snapshot) => Promise<Uint8Array>
let snapshotEncoder: SnapshotEncoder | null = null
/** Browsers install a worker encoder. Native legacy tooling keeps its portable
 * synchronous fallback; the mobile app's live store is owned by Rust. */
export function setSnapshotEncoder(encoder: SnapshotEncoder | null) {
  snapshotEncoder = encoder
}

// Use fflate's *synchronous* API on purpose — the async variants spin up a
// Web Worker, which doesn't exist in React Native, and the platform
// CompressionStream / `new Blob([Uint8Array])` path also fails on RN.
// gzipSync runs on the JS thread; snapshots are small enough that this
// hasn't been a perf problem in practice.
function gzip(input: Uint8Array): Promise<Uint8Array> {
  return Promise.resolve(gzipSync(input))
}

function gunzip(input: Uint8Array): Promise<Uint8Array> {
  return Promise.resolve(gunzipSync(input))
}

/** The portable encoder: JSON and gzip on the calling thread. Browsers use it
 * only when the snapshot worker cannot run (see createSnapshotEncoder). */
export async function encodeSnapshot(stamped: Snapshot): Promise<Uint8Array> {
  const json = JSON.stringify(stamped)
  const bytes = new TextEncoder().encode(json)
  return gzip(bytes)
}

/** `exportedAt` re-encodes with an earlier stamp: sync compares the result
 * with what it uploaded then, to tell whether anything changed. */
export async function serialize(
  snap: Snapshot,
  exportedAt: string = new Date().toISOString()
): Promise<Uint8Array> {
  const stamped: Snapshot = {
    ...snap,
    schema_version: SCHEMA_VERSION,
    exported_at: exportedAt,
  }
  if (snapshotEncoder) return snapshotEncoder(stamped)
  return encodeSnapshot(stamped)
}

export interface ParseResult {
  snapshot: Snapshot
  migrated: boolean
}

export async function parse(bytes: Uint8Array): Promise<ParseResult> {
  const raw = await gunzip(bytes)
  const json = new TextDecoder().decode(raw)
  const obj = JSON.parse(json) as Snapshot
  return migrate(obj)
}

/**
 * The data was written by a newer build. Unlike a damaged file, it is fine:
 * this build must not load an older copy in its place or write over it.
 */
export class SnapshotTooNewError extends Error {
  constructor(readonly version: number) {
    super(`Snapshot schema_version ${version} is newer than supported ${SCHEMA_VERSION}`)
    this.name = "SnapshotTooNewError"
  }
}

function migrate(snap: Snapshot): ParseResult {
  const v = snap.schema_version ?? 0
  if (v > SCHEMA_VERSION) throw new SnapshotTooNewError(v)
  let s = snap
  let migrated = v < SCHEMA_VERSION
  if (v < 2) {
    // v1 → v2: add kind to exercises (default by category), add nullable
    // distance/time fields to sets. Existing fields take precedence in the
    // unlikely case they're already present on the row.
    s = {
      ...s,
      exercises: s.exercises.map((e) => ({
        ...e,
        kind:
          e.kind ?? (e.category === "cardio" ? "distance_time" : "weight_reps"),
      })),
      sets: s.sets.map((row) => ({
        ...row,
        distance_m: row.distance_m ?? null,
        distance_unit_display: row.distance_unit_display ?? "",
        time_seconds: row.time_seconds ?? null,
      })),
    }
  }
  if (v < 4) {
    s = {
      ...s,
      sets: s.sets.map((row) => ({
        ...row,
        is_position_pr: row.is_position_pr ?? false,
        was_position_pr: row.was_position_pr ?? false,
      })),
    }
  }
  if (v < 5) {
    // v4 → v5: lift per-workout notes onto the date. Empty / whitespace-only
    // notes are dropped so we don't keep blank rows. If a snapshot already
    // has day_notes (hand-built / partial), keep those and only fill gaps.
    const existing = new Map(
      (s.day_notes ?? []).map((n) => [n.date, n.text] as const)
    )
    for (const w of s.workouts) {
      const text = (w.notes ?? "").trim()
      if (!text || existing.has(w.date)) continue
      existing.set(w.date, text)
    }
    // Every note that mattered is now on the date. Blank the leftovers so a
    // deleted day note cannot resurrect on export. This runs ONLY on the
    // v4 -> v5 hop: from v6 on, workout.notes is a real per-session note and
    // blanking it on every hydrate would silently delete user data.
    s = {
      ...s,
      day_notes: [...existing].map(([date, text]) => ({ date, text })),
      workouts: s.workouts.map((w) => (w.notes ? { ...w, notes: "" } : w)),
    }
  }
  if (v < 6) {
    // v5 -> v6: workout.notes becomes canonical again, as a per-session note
    // that coexists with the day_notes row for the same date. Under v5 the
    // field was dead, so any value still on a v5 row is leftover garbage (a
    // hand-built or partially-migrated blob) — blank it once here rather than
    // promoting it to a session note the user never wrote. From v6 on nothing
    // touches the field again.
    s = {
      ...s,
      workouts: s.workouts.map((w) =>
        w.notes ? { ...w, notes: "" } : { ...w, notes: w.notes ?? "" }
      ),
    }
  }
  if (v < 7) {
    // v6 -> v7: per-exercise-per-day notes. Nothing to lift from an older
    // field — this is new storage, so every existing row starts empty.
    s = {
      ...s,
      workout_exercises: s.workout_exercises.map((we) => ({
        ...we,
        note: we.note ?? "",
      })),
    }
  }
  // v7 -> v8 has no shape change, so there is no branch for it. PR comparison
  // moved to units.ts's weightKey, which makes every flag computed under the
  // old raw-float rule stale; `migrated` is already true for the bump, and
  // persist.ts:hydrate() runs recomputeAllPrs() whenever it is.
  return {
    snapshot: { ...s, schema_version: SCHEMA_VERSION },
    migrated,
  }
}
