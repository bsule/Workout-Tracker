// Keeps the watch and the engine in step. One job runs at a time: a job saves
// what the watch sent, then sends the watch the result. The order matters. A
// saved entry leaves the watch's own queue when the next state arrives, so
// that state must already include it.

import type { Exercise, UserSettings } from "@lift/core/types"
import { addDays } from "@lift/core/dates"
import type { CategoryStylesView } from "@lift/core/categoryStyles"
import type { LastTime } from "@lift/engine-client/react"
import type { ThemeMode } from "../theme/themeMode"
import { applyWatchEntry, parseWatchEntry, type EntryApi, type EntryTimer } from "./entries"
import { buildWatchState, signedOutState, watchDate, type WatchState } from "./state"

/** Long enough to stay out of the set logger's save animation. */
export const COMMIT_DELAY_MS = 1500
/** Last times are one engine read each, so only the newest are looked up. */
export const LAST_TIME_LIMIT = 60

export interface WatchNative {
  /** True when a watch is paired and has the app. */
  isActive(): boolean
  pending(): { id: string; json: string }[]
  acknowledge(ids: string[]): void
  /** `urgent` also wakes the watch face circle, which iOS rations per day. */
  publish(json: string, urgent: boolean): void
  /** A run begins: it covers everything the watch sent until now. */
  started(): void
  /** The phone may suspend again, unless the watch sent more since `started`. */
  finished(): void
}

export interface WatchSession {
  account: string
  api: EntryApi & {
    listExercises(): Promise<Exercise[]>
    getSettings(): Promise<UserSettings>
    getLastTime(exerciseId: number, date: string): Promise<LastTime>
  }
}

export interface WatchLinkDeps {
  native: WatchNative
  timer: EntryTimer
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
  let queuedRun: { force: boolean; cachedOnly: boolean; done: Promise<void> } | null = null
  let waiting: ReturnType<typeof setTimeout> | null = null
  let lastJson: string | null = null
  let lastFace: string | null = null
  let rejected: string[] = []

  async function drain(s: WatchSession): Promise<boolean> {
    let changed = false
    // In the order they were tapped, whatever order they arrived in: a change
    // to a set comes after the set.
    const entries = native
      .pending()
      .map(({ id, json }) => ({ id, entry: parseWatchEntry(json) }))
      .sort((a, b) => (a.entry?.at ?? 0) - (b.entry?.at ?? 0))
    for (const { id, entry } of entries) {
      if (session !== s) return changed
      // Another account's sets wait for that account to sign in.
      if (entry && entry.account !== s.account) continue
      try {
        const result = entry ? await applyWatchEntry(entry, s.api, deps.timer, deps.now) : "rejected"
        if (result === "early") continue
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
      .slice(0, LAST_TIME_LIMIT)
      .map((e) => e.id)
    const wanted = new Set([...recent, ...(workout?.exercises ?? []).map((we) => we.exercise.id)])
    // Read each time: an edit to any older day can change one. One after the
    // other, so a set being saved waits for one short read at most.
    const lastTimes = new Map<number, LastTime>()
    for (const id of wanted) lastTimes.set(id, await s.api.getLastTime(id, date))

    return buildWatchState({
      account: s.account,
      now,
      date,
      workout,
      exercises,
      lastTimes,
      settings,
      mark: deps.timer.getMark(),
      theme,
      categories,
      rejected,
    })
  }

  async function run(force: boolean, cachedOnly: boolean) {
    const s = session
    native.started()
    try {
      if (!s) return
      if (cachedOnly && lastJson !== null && native.isActive() && native.pending().length === 0) {
        native.publish(lastJson, false)
        return
      }
      const saved = await drain(s)
      if (session !== s) return
      // A cached state older than these acknowledgments must never be resent.
      if (saved) lastJson = null
      if (!native.isActive()) return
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
    const face = JSON.stringify([state.timer?.startedAt, state.timer?.endsAt])
    const urgent = lastFace !== null && face !== lastFace
    lastFace = face
    native.publish(json, urgent)
  }

  function enqueue(force: boolean, cachedOnly = false) {
    if (waiting) cachedOnly = false
    if (waiting) clearTimeout(waiting)
    waiting = null
    if (queuedRun) {
      queuedRun.force ||= force
      queuedRun.cachedOnly &&= cachedOnly
      return queuedRun.done
    }
    const job = { force, cachedOnly }
    queue = queue.then(() => {
      queuedRun = null
      return run(job.force, job.cachedOnly)
    })
    queuedRun = Object.assign(job, { done: queue })
    return queue
  }

  return {
    /** The signed-in account's engine opened, or null on sign-out. */
    bind(next: WatchSession | null): Promise<void> {
      session = next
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
    received(alreadySaved = false): Promise<void> {
      return enqueue(true, alreadySaved)
    },
  }
}
