// Pure rules for the rest timer outside the app (iOS Live Activity, Android
// ongoing notification). No native or store access, so tests/ can import it.

import type { UserSettings } from "./types"

export const CUTOFF_DEFAULT_S = 360
export const CUTOFF_MIN_S = 30
export const CUTOFF_MAX_S = 900

export interface RestTimerSettings {
  enabled: boolean
  cutoffS: number
}

/** Reads the two settings with their defaults. A stored cutoff outside the
 *  valid range (hand-edited import, older client) is clamped, not trusted. */
export function restTimerSettings(
  s: Pick<UserSettings, "rest_timer_activity" | "rest_timer_cutoff_s">
): RestTimerSettings {
  const raw = s.rest_timer_cutoff_s
  return {
    enabled: s.rest_timer_activity ?? true,
    cutoffS:
      typeof raw === "number" && Number.isFinite(raw)
        ? clampCutoff(raw)
        : CUTOFF_DEFAULT_S,
  }
}

export function clampCutoff(s: number): number {
  return Math.min(CUTOFF_MAX_S, Math.max(CUTOFF_MIN_S, Math.round(s)))
}

/**
 * Parses what the user typed in the "Hide timer after" field.
 * "6" is minutes. "6:30", "06:30" and "0:45" are minutes and seconds.
 * Returns seconds, or null when the text is not a time. It does not clamp:
 * the caller decides whether 20:00 is an error or a clamp.
 */
export function parseCutoff(text: string): number | null {
  const t = text.trim()
  const minsOnly = /^(\d{1,2})$/.exec(t)
  if (minsOnly) return Number(minsOnly[1]) * 60
  const minsSecs = /^(\d{1,2}):(\d{2})$/.exec(t)
  if (!minsSecs) return null
  const secs = Number(minsSecs[2])
  if (secs > 59) return null
  return Number(minsSecs[1]) * 60 + secs
}

/** A typed cutoff in seconds, or the message to show for it. */
export function checkCutoff(text: string): { secs: number } | { error: string } {
  const secs = parseCutoff(text)
  if (secs == null) {
    return { error: "Enter minutes, like 6, or minutes and seconds, like 6:30." }
  }
  if (secs < CUTOFF_MIN_S || secs > CUTOFF_MAX_S) {
    return { error: `Enter a time from ${formatCutoff(CUTOFF_MIN_S)} to ${formatCutoff(CUTOFF_MAX_S)}.` }
  }
  return { secs }
}

/** 390 → "6:30", 360 → "6:00". */
export function formatCutoff(s: number): string {
  const m = Math.floor(s / 60)
  const sec = s % 60
  return `${m}:${String(sec).padStart(2, "0")}`
}

export type RestTimerAction = "start" | "update" | "end" | "none"

/**
 * What to do when a set is saved. `running` is the timer this process last
 * showed, or null. A timer still inside its cutoff is updated in place, so
 * the Dynamic Island does not play its start animation again.
 */
export function decideOnSet(
  running: { endsAt: number } | null,
  now: number,
  enabled: boolean
): RestTimerAction {
  if (!enabled) return running ? "end" : "none"
  if (running && now < running.endsAt) return "update"
  return "start"
}

/**
 * What to do when the app returns to the foreground. iOS cannot run our code
 * while the app is suspended, so a timer past its cutoff can still be on the
 * Lock Screen. `shown` is the timer the OS reports as on screen, which can
 * come from an earlier process (the OS may kill a suspended app mid-rest).
 * A timer inside its cutoff is left alone: the user is still resting.
 */
export function decideOnForeground(
  shown: { endsAt: number } | null,
  now: number,
  enabled: boolean
): "end" | "none" {
  if (!shown) return "none"
  if (!enabled) return "end"
  return now >= shown.endsAt ? "end" : "none"
}

/** A manual reset or stop from the "since last set" menu. Device-local and
 *  in memory only: it is never a set and never enters the snapshot. `date`
 *  is the workout day (YYYY-MM-DD) it was made on; other days ignore it. */
export interface TimerMark {
  kind: "reset" | "stop"
  atMs: number
  date: string
}

/** Holds the last mark. One per app. */
export function createTimerMarkStore() {
  let mark: TimerMark | null = null
  const listeners = new Set<() => void>()
  const set = (next: TimerMark | null) => {
    mark = next
    for (const l of listeners) l()
  }
  return {
    get: (): TimerMark | null => mark,
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    set,
    clear() {
      if (mark) set(null)
    },
  }
}

/**
 * What the in-app "since last set" ticker counts from on the workout for
 * `date`. `setAnchorMs` is the last logged set (or null). A mark made on
 * another day is ignored, so a reset today does not start a count on an old
 * workout. A set saved after the mark wins, so the next real set takes over
 * as usual. Otherwise a reset counts from the reset, and a stop hides the
 * ticker (null).
 */
export function tickerAnchor(
  setAnchorMs: number | null,
  mark: TimerMark | null,
  date: string | null
): number | null {
  if (!mark || mark.date !== date) return setAnchorMs
  if (setAnchorMs != null && setAnchorMs > mark.atMs) return setAnchorMs
  return mark.kind === "reset" ? mark.atMs : null
}

/**
 * The last logged set the "since last set" ticker counts from, before any
 * manual reset or stop (tickerAnchor applies that). In order:
 * - `pendingAddMs`: a set the user just saved whose row has not landed yet;
 * - the newest logged row in `sets` (planned rows carry a synthetic
 *   created_at and never anchor rest);
 * - `fallbackIso`: the latest logged set of another exercise in the same
 *   workout, so the ticker keeps running when the user switches exercises
 *   before logging anything on the new one.
 */
export function lastSetAnchorMs({
  pendingAddMs,
  sets,
  fallbackIso,
}: {
  pendingAddMs: number | null
  sets: readonly { is_planned?: boolean; created_at: string }[]
  fallbackIso: string | null
}): number | null {
  if (pendingAddMs != null) return pendingAddMs
  for (let i = sets.length - 1; i >= 0; i--) {
    const s = sets[i]
    if (s.is_planned) continue
    const parsed = Date.parse(s.created_at)
    // Only the newest logged row counts: an unreadable timestamp there means
    // no anchor from this exercise, not a fall-through to an older row.
    if (Number.isFinite(parsed)) return parsed
    break
  }
  if (!fallbackIso) return null
  const parsed = Date.parse(fallbackIso)
  return Number.isFinite(parsed) ? parsed : null
}

export type SetsChangedAction =
  | { kind: "none" }
  | { kind: "end" }
  // `setIso`: the created_at of the set it now counts from, or null when it
  // counts from a reset.
  | { kind: "move"; exerciseName: string; startedAt: number; setIso: string | null }

/**
 * What the timer outside the app does after the sets change, when it counts
 * from a logged set. `anchorIso` is that set's created_at, and `workoutSets`
 * are the sets of its workout (on `date`). While the set is there nothing
 * changes. Once it is gone (deleted, its exercise removed, the workout
 * deleted) the timer follows the in-app ticker: the newest logged set left,
 * unless a later reset or stop on that day (tickerAnchor) says otherwise. It
 * ends when that leaves nothing, or a start already past the cutoff. An edit
 * that moves the set's time (its rest field) comes out as a move to the new
 * time. `shownName` names a timer that now counts from a reset.
 */
export function decideOnSetsChanged({
  anchorIso,
  workoutSets,
  date,
  mark,
  shownName,
  now,
  cutoffS,
}: {
  anchorIso: string
  workoutSets: readonly { is_planned?: boolean; created_at: string; exerciseName: string }[]
  date: string
  mark: TimerMark | null
  shownName: string
  now: number
  cutoffS: number
}): SetsChangedAction {
  let newest: { at: number; iso: string; exerciseName: string } | null = null
  for (const s of workoutSets) {
    // Planned rows carry a synthetic created_at and never anchor rest.
    if (s.is_planned) continue
    if (s.created_at === anchorIso) return { kind: "none" }
    const at = Date.parse(s.created_at)
    if (Number.isFinite(at) && (!newest || at > newest.at)) {
      newest = { at, iso: s.created_at, exerciseName: s.exerciseName }
    }
  }
  const startedAt = tickerAnchor(newest?.at ?? null, mark, date)
  if (startedAt == null || now >= startedAt + cutoffS * 1000) return { kind: "end" }
  if (newest && newest.at === startedAt) {
    return { kind: "move", exerciseName: newest.exerciseName, startedAt, setIso: newest.iso }
  }
  return { kind: "move", exerciseName: shownName, startedAt, setIso: null }
}
