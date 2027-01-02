// What the phone tells the watch. Pure: no native or store access, so tests/
// can import it. The Swift side decodes exactly this shape
// (mobile/targets/watch/PhoneState.swift); change both together.

import type { Exercise, UserSettings, Workout, WorkoutSet } from "@lift/core/types"
import { addDays } from "@lift/core/dates"
import type { CategoryStylesView } from "@lift/core/categoryStyles"
import { restTimerSettings, tickerAnchor, type TimerMark } from "@lift/core/restTimer"
import type { LastTime } from "@lift/engine-client/react"
import { isCardioCategory, seedSetForm, weightFieldValue } from "@lift/core/setLogger"
import { weightStep } from "@lift/core/units"
import { isEmptyExercise } from "@lift/core/workouts"
import { darkColors, lightColors } from "../theme/themeColors"
import type { ThemeMode } from "../theme/themeMode"
import { RECENT_SET_MS, newestSet, newestSetAt } from "../state/dayRollover"

/** Weights are in the display unit (minutes for cardio). Reps are whole: the
 *  watch reads them as an integer, and drops the whole state for a fraction. */
export interface WatchSet {
  id: number
  weight: number
  reps: number
  planned: boolean
  pr: boolean
  at: number
}

export interface WatchForm {
  weight: number
  reps: number
}

export interface WatchExercise {
  id: number
  name: string
  category: string
  cardio: boolean
  form: WatchForm
  sets: WatchSet[]
}

/** The phone's "Last time" card. */
export interface WatchHistory {
  last: { date: string; sets: WatchForm[] } | null
  top: (WatchForm & { date: string })[]
}

export interface WatchLibraryItem {
  id: number
  name: string
  category: string
  cardio: boolean
  /** Null when the exercise has no history: the watch uses `defaults`. */
  form: WatchForm | null
  history: WatchHistory | null
  /** Days since it was last done, or null. Recents sort by it. */
  ago: number | null
}

export interface WatchTheme {
  light: boolean
  background: string
  foreground: string
  muted: string
  primary: string
  secondary: string
  destructive: string
  prText: string
  /** "r,g,b" of the translucent fills and hairlines. */
  overlay: string
}

export interface WatchTimer {
  name: string
  startedAt: number
  endsAt: number
}

export interface WatchState {
  version: 1
  /** Null when signed out. */
  account: string | null
  date: string
  unit: "kg" | "lb"
  step: number
  /** Where the form starts for an exercise with no history. */
  defaults: { lift: WatchForm; cardio: WatchForm }
  cutoffS: number
  lastSetAt: number | null
  timer: WatchTimer | null
  theme: WatchTheme
  categories: { id: string; label: string; color: string }[]
  exercises: WatchExercise[]
  library: WatchLibraryItem[]
  /** Entries the phone could not save, so the watch can say so. */
  rejected: string[]
}

/** The palette the user picked in the app's settings, and nothing else: the
 *  appearance of iOS or watchOS plays no part. */
export function watchTheme(mode: ThemeMode): WatchTheme {
  const c = mode === "light" ? lightColors : darkColors
  return {
    light: mode === "light",
    background: c.background,
    foreground: c.foreground,
    muted: c.muted,
    primary: c.primary,
    secondary: c.secondary,
    destructive: c.destructive,
    prText: c.prText,
    overlay: c.overlayRgb,
  }
}

/** How the watch names a logged set: the moment it was tapped. */
export const tapTime = (s: Pick<WorkoutSet, "created_at">): number => Date.parse(s.created_at) || 0

/** What seedSetForm gives with nothing logged. Sent, so the watch has no copy. */
function defaultForm(isCardio: boolean): WatchForm {
  return seedSetForm({ sets: [], isPlanned: false, history: [], top: null, workoutDate: null, isCardio })
}
const defaults = { lift: defaultForm(false), cardio: defaultForm(true) }

/**
 * The day the watch shows. A workout that crosses midnight stays on the day it
 * started, by the app's own rule (dayRollover.ts): a set logged there in the
 * last RECENT_SET_MS, and nothing logged on the new day yet.
 */
export function watchDate(
  today: string,
  now: number,
  todayWorkout: Workout | null,
  yesterdayWorkout: Workout | null
): string {
  if (newestSetAt(todayWorkout) != null) return today
  const last = newestSetAt(yesterdayWorkout)
  const age = last == null ? null : now - last
  return age != null && age >= 0 && age < RECENT_SET_MS ? addDays(today, -1) : today
}

/** The running rest timer, by the same rule as the in-app ticker. */
export function watchTimer(
  workout: Workout | null,
  date: string,
  mark: TimerMark | null,
  cutoffS: number,
  now: number
): WatchTimer | null {
  const newest = newestSet(workout)
  const startedAt = tickerAnchor(newest?.at ?? null, mark, date)
  if (startedAt == null) return null
  const endsAt = startedAt + cutoffS * 1000
  return now >= endsAt ? null : { name: newest?.exercise.exercise.name ?? "", startedAt, endsAt }
}

export interface WatchStateInput {
  account: string
  now: number
  date: string
  workout: Workout | null
  exercises: readonly Exercise[]
  /** What the phone's "Last time" card shows, per exercise id. */
  lastTimes: ReadonlyMap<number, LastTime>
  settings: UserSettings
  mark: TimerMark | null
  theme: ThemeMode
  categories: CategoryStylesView
  rejected: readonly string[]
}

export function buildWatchState(input: WatchStateInput): WatchState {
  const { workout, date, lastTimes, settings } = input
  const unit = settings.weight_unit
  const { cutoffS } = restTimerSettings(settings)
  const theme = watchTheme(input.theme)
  const palette = (input.theme === "light" ? lightColors : darkColors).cat

  const form = (sets: readonly WorkoutSet[], exerciseId: number, isCardio: boolean): WatchForm => {
    const seed = seedSetForm({
      sets,
      isPlanned: false,
      history: [],
      top: lastTimes.get(exerciseId)?.prefill ?? null,
      workoutDate: date,
      isCardio,
    })
    return { weight: weightFieldValue(seed.weight, unit, isCardio), reps: Math.round(seed.reps) }
  }

  const history = (exerciseId: number, isCardio: boolean): WatchHistory | null => {
    const data = lastTimes.get(exerciseId)
    if (!data || (!data.last && data.top.length === 0)) return null
    const shown = (weight: number, reps: number) => ({
      weight: weightFieldValue(weight, unit, isCardio),
      reps: Math.round(reps),
    })
    return {
      last: data.last && { date: data.last.date, sets: data.last.sets.map((s) => shown(s.weight, s.reps)) },
      top: data.top.map((r) => ({ ...shown(r.weightKg, r.reps), date: r.date })),
    }
  }

  const exercises = (workout?.exercises ?? []).filter((we) => !isEmptyExercise(we)).map((we): WatchExercise => {
    const cardio = isCardioCategory(we.exercise.category)
    return {
      id: we.exercise.id,
      name: we.exercise.name,
      category: we.exercise.category,
      cardio,
      form: form(we.sets, we.exercise.id, cardio),
      sets: we.sets.map((s) => ({
        id: s.id,
        weight: weightFieldValue(s.weight, unit, cardio),
        reps: Math.round(s.reps ?? 0),
        planned: s.is_planned === true,
        pr: s.is_pr,
        at: s.is_planned ? 0 : tapTime(s),
      })),
    }
  })

  const library = input.exercises.map((e): WatchLibraryItem => {
    const cardio = isCardioCategory(e.category)
    return {
      id: e.id,
      name: e.name,
      category: e.category,
      cardio,
      form: lastTimes.get(e.id)?.prefill ? form([], e.id, cardio) : null,
      history: history(e.id, cardio),
      ago: e.last_performed_days_ago ?? null,
    }
  })

  const { categories, labels, colors } = input.categories
  return {
    version: 1,
    account: input.account,
    date,
    unit,
    step: weightStep(settings),
    defaults,
    cutoffS,
    lastSetAt: newestSetAt(workout),
    timer: watchTimer(workout, date, input.mark, cutoffS, input.now),
    theme,
    categories: categories.map((c) => ({
      id: c,
      label: labels[c] ?? c,
      color: colors[c] ?? palette[c] ?? theme.muted,
    })),
    exercises,
    library,
    rejected: [...input.rejected],
  }
}

/** Sent on sign-out, so the watch drops the account's workouts. It keeps the
 *  theme: the setting belongs to the app, not the account. */
export function signedOutState(theme: ThemeMode): WatchState {
  return {
    version: 1,
    account: null,
    date: "",
    unit: "lb",
    step: 5,
    defaults,
    cutoffS: 360,
    lastSetAt: null,
    timer: null,
    theme: watchTheme(theme),
    categories: [],
    exercises: [],
    library: [],
    rejected: [],
  }
}
