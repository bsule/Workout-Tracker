/** A set logged this recently on the old day means the workout is still going,
 *  so a session that crosses midnight stays on the day it started. */
export const RECENT_SET_MS = 4 * 60 * 60 * 1000

/** Waited after a popup or screen closes, so its fade or slide finishes and a
 *  save it deferred goes out before the day changes underneath. */
export const RELEASE_DELAY_MS = 400

type Move = (from: string, to: string) => void

/**
 * Moves the active date on when the app comes back on a new day.
 *
 * The app reads "today" once, at launch. Left in the background overnight it
 * still showed yesterday, and + logged today's sets there. On every return
 * (`returned`) this moves the date to the new today, but only when:
 * - the date is still the old today, not a day the user went to;
 * - nothing that belongs to the old day is open (`hold`). It waits for that
 *   to close, then checks again;
 * - no set was logged on the old day in the last RECENT_SET_MS. That is
 *   checked again on the next return.
 */
export function createDayRollover({
  today,
  now,
  onDate,
}: {
  today: () => string
  now: () => number
  onDate: (date: string) => void
}) {
  let date = today()
  // The day `date` counted as "today" for. Kept while a move is put off.
  let lastToday = date
  let pending = false
  let holds = 0
  let run = 0
  let readLastSetAt: ((date: string) => Promise<number | null>) | null = null
  const moveListeners = new Set<Move>()

  async function check(): Promise<void> {
    const mine = ++run
    if (!pending || holds > 0) return
    if (today() === lastToday) {
      pending = false
      return
    }
    if (date !== lastToday) {
      lastToday = today()
      pending = false
      return
    }
    // Signed out: no workouts to ask about. The next sign-in checks again.
    if (!readLastSetAt) return
    const from = date
    let lastSetAt: number | null
    try {
      lastSetAt = await readLastSetAt(from)
    } catch {
      return // Unknown, so stay put. The next return asks again.
    }
    // Something opened, or a newer check took over, while this one read.
    if (mine !== run || holds > 0) return
    if (date !== from) return check()
    pending = false
    const age = lastSetAt == null ? null : now() - lastSetAt
    if (age != null && age >= 0 && age < RECENT_SET_MS) return
    const to = today()
    if (to === from) return
    lastToday = to
    date = to
    onDate(to)
    for (const listener of moveListeners) listener(from, to)
  }

  return {
    initialDate: date,
    /** The user went to a day. Picking today settles any move still due. */
    select(next: string) {
      date = next
      if (next === today()) lastToday = next
      onDate(next)
    },
    /** The app came back to the foreground. */
    returned(): Promise<void> {
      pending = true
      return check()
    },
    /** Keeps the day still until the returned function is called. */
    hold(): () => void {
      holds++
      let released = false
      return () => {
        if (released) return
        released = true
        holds--
        if (holds === 0 && pending) setTimeout(() => void check(), RELEASE_DELAY_MS)
      }
    },
    /** Where to read a day's newest logged set from; null while signed out. */
    setReader(reader: ((date: string) => Promise<number | null>) | null) {
      readLastSetAt = reader
      run++ // Drops an answer still on its way from the last account.
    },
    onMove(listener: Move): () => void {
      moveListeners.add(listener)
      return () => {
        moveListeners.delete(listener)
      }
    },
  }
}

export type DayRollover = ReturnType<typeof createDayRollover>

/** The newest logged set of a workout: when it was saved, and its exercise's
 *  row. Planned rows carry a made-up time and do not count. */
export function newestSet<
  E extends { sets: readonly { is_planned?: boolean; created_at: string }[] },
>(workout: { exercises: readonly E[] } | null): { at: number; exercise: E } | null {
  let newest: { at: number; exercise: E } | null = null
  for (const exercise of workout?.exercises ?? []) {
    for (const s of exercise.sets) {
      if (s.is_planned) continue
      const at = Date.parse(s.created_at)
      if (Number.isFinite(at) && (!newest || at > newest.at)) newest = { at, exercise }
    }
  }
  return newest
}

/** When the newest logged set of a workout was saved. */
export function newestSetAt(workout: Parameters<typeof newestSet>[0]): number | null {
  return newestSet(workout)?.at ?? null
}

/** Holds the day while a stack screen covers `navigation`'s own route. */
export function holdWhileCovered(
  rollover: Pick<DayRollover, "hold">,
  navigation: {
    isFocused(): boolean
    addListener(event: "focus" | "blur", listener: () => void): () => void
  }
): () => void {
  let release: (() => void) | null = null
  const cover = () => {
    release ??= rollover.hold()
  }
  const uncover = () => {
    release?.()
    release = null
  }
  const stops = [navigation.addListener("blur", cover), navigation.addListener("focus", uncover)]
  if (!navigation.isFocused()) cover()
  return () => {
    for (const stop of stops) stop()
    uncover()
  }
}
