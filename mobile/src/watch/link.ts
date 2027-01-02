// Keeps the watch and the engine in step. One job runs at a time: a job saves
// what the watch sent, then sends the watch the result. The order matters. A
// saved entry leaves the watch's own queue when the next state arrives, so
// that state must already include it.

import type { Exercise, UserSettings, Workout } from "@lift/core/types"
import { addDays } from "@lift/core/dates"
import type { CategoryStylesView } from "@lift/core/categoryStyles"
import type { TimerMark } from "@lift/core/restTimer"
import type { ThemeMode } from "../theme/themeMode"
import { applyWatchEntry, parseWatchEntry, type EntryApi, type EntryTimer } from "./entries"
import { buildWatchState, signedOutState, watchDate, type WatchForm, type WatchState } from "./state"

/** Long enough to stay out of the set logger's save animation. */
export const COMMIT_DELAY_MS = 1500
/** Prefills are one engine read each, so only the newest are looked up. */
export const PREFILL_LIMIT = 60

export interface WatchNative {
  /** True when a watch is paired and has the app. */
  isActive(): boolean
  pending(): { id: string; json: string }[]
  acknowledge(ids: string[]): void
  /** `urgent` also wakes the watch face circle, which iOS rations per day. */
  publish(json: string, urgent: boolean): void
  /** The phone may suspend again. */
  finished(): void
}

export interface WatchSession {
  account: string
  api: EntryApi & {
    listExercises(): Promise<Exercise[]>
    getSettings(): Promise<UserSettings>
    getPrefill(exerciseId: number, date: string): Promise<WatchForm | null>
  }
}

export interface WatchLinkDeps {
  native: WatchNative
  timer: EntryTimer & { getMark(): TimerMark | null }
  theme(): Promise<ThemeMode>
  categories(): Promise<CategoryStylesView>
  today(): string
  now(): number
  warn(error: unknown): void
}

export function createWatchLink(deps: WatchLinkDeps) {
  const { native } = deps
  let session: WatchSession | null = null
  let everBound = false
  let queue: Promise<void> = Promise.resolve()
  let waiting: ReturnType<typeof setTimeout> | null = null
  let lastJson: string | null = null
  let lastFace: string | null = null
  let rejected: string[] = []
  let prefills = new Map<string, WatchForm | null>()

  async function drain(s: WatchSession): Promise<boolean> {
    let changed = false
    for (const { id, json } of native.pending()) {
      if (session !== s) return changed
      const entry = parseWatchEntry(json)
      // Another account's sets wait for that account to sign in.
      if (entry && entry.account !== s.account) continue
      try {
        const result = entry ? await applyWatchEntry(entry, s.api, deps.timer, deps.now) : "rejected"
        if (result === "rejected") rejected = [...rejected, id].slice(-20)
        native.acknowledge([id])
        changed = true
      } catch (error) {
        // Stop here: the sets after it belong after it. The next run retries.
        deps.warn(error)
        return changed
      }
    }
    return changed
  }

  async function read(s: WatchSession): Promise<WatchState> {
    const today = deps.today()
    const yesterday = addDays(today, -1)
    const [onToday, onYesterday, exercises, settings, theme, categories] = await Promise.all([
      s.api.getWorkoutByDate(today),
      s.api.getWorkoutByDate(yesterday),
      s.api.listExercises(),
      s.api.getSettings(),
      deps.theme(),
      deps.categories(),
    ])
    const now = deps.now()
    const date = watchDate(today, now, onToday, onYesterday)
    const workout = date === today ? onToday : onYesterday

    const recent = exercises
      .filter((e) => e.last_performed_days_ago != null)
      .sort((a, b) => a.last_performed_days_ago! - b.last_performed_days_ago!)
      .slice(0, PREFILL_LIMIT)
    const wanted = new Map<number, string>()
    for (const e of recent) wanted.set(e.id, `${date}:${e.id}:${e.last_performed_days_ago}`)
    for (const we of workout?.exercises ?? []) {
      if (!wanted.has(we.exercise.id)) wanted.set(we.exercise.id, `${date}:${we.exercise.id}:`)
    }
    const kept = new Map<string, WatchForm | null>()
    const byId = new Map<number, WatchForm | null>()
    for (const [id, key] of wanted) {
      const value = prefills.has(key) ? prefills.get(key)! : await s.api.getPrefill(id, date)
      kept.set(key, value)
      byId.set(id, value)
    }
    prefills = kept

    return buildWatchState({
      account: s.account,
      now,
      date,
      workout,
      exercises,
      prefills: byId,
      settings,
      mark: deps.timer.getMark(),
      theme,
      categories,
      rejected,
    })
  }

  async function run(force: boolean) {
    const s = session
    try {
      if (!s) return
      const saved = await drain(s)
      if (session !== s || !native.isActive()) return
      const state = await read(s)
      if (session !== s) return
      send(state, force || saved)
    } catch (error) {
      deps.warn(error)
    } finally {
      native.finished()
    }
  }

  function send(state: WatchState, force: boolean) {
    const json = JSON.stringify(state)
    if (!force && json === lastJson) return
    lastJson = json
    // Only what the watch face circle shows.
    const logged = state.exercises.reduce((n, e) => n + e.sets.filter((x) => !x.planned).length, 0)
    const face = JSON.stringify([state.account, state.date, logged, state.timer?.startedAt, state.timer?.endsAt])
    const urgent = lastFace !== null && face !== lastFace
    lastFace = face
    native.publish(json, urgent)
  }

  function enqueue(force: boolean) {
    if (waiting) clearTimeout(waiting)
    waiting = null
    queue = queue.then(() => run(force))
    return queue
  }

  return {
    /** The signed-in account's engine opened, or null on sign-out. */
    bind(next: WatchSession | null): Promise<void> {
      session = next
      prefills = new Map()
      rejected = []
      lastJson = null
      if (next) {
        everBound = true
        return enqueue(true)
      }
      if (waiting) clearTimeout(waiting)
      waiting = null
      // A cold start also passes through here before the user is known. That
      // is no sign-out, and must not empty the watch.
      if (!everBound) return queue
      everBound = false
      queue = queue.then(async () => {
        if (session || !native.isActive()) return
        send(signedOutState(await deps.theme()), true)
      }).catch(deps.warn)
      return queue
    },
    /** Something the watch shows may have changed. */
    changed() {
      if (!session || waiting || !native.isActive()) return
      waiting = setTimeout(() => void enqueue(false), COMMIT_DELAY_MS)
    },
    /** The watch sent something, or asks for the current state. */
    received(): Promise<void> {
      return enqueue(true)
    },
  }
}
