import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  RECENT_SET_MS,
  RELEASE_DELAY_MS,
  createDayRollover,
  holdWhileCovered,
  newestSetAt,
} from "../mobile/src/state/dayRollover"

const MON = "2026-09-21"
const TUE = "2026-09-22"
const HOUR = 60 * 60 * 1000

function setup(lastSetAt: number | null = null) {
  const clock = { today: MON, now: 100 * HOUR }
  const shown: string[] = []
  const moved = vi.fn()
  const read = vi.fn(async (_date: string): Promise<number | null> => lastSetAt)
  const rollover = createDayRollover({
    today: () => clock.today,
    now: () => clock.now,
    onDate: (d) => shown.push(d),
  })
  rollover.setReader(read)
  rollover.onMove(moved)
  return { clock, shown, moved, read, rollover }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe("day rollover", () => {
  it("moves the old today to the new one on return", async () => {
    const t = setup()
    t.clock.today = TUE
    await t.rollover.returned()
    expect(t.read).toHaveBeenCalledWith(MON)
    expect(t.shown).toEqual([TUE])
    expect(t.moved).toHaveBeenCalledWith(MON, TUE)
  })

  it("does nothing, and reads nothing, on the same day", async () => {
    const t = setup()
    await t.rollover.returned()
    expect(t.shown).toEqual([])
    expect(t.read).not.toHaveBeenCalled()
  })

  it("leaves a day the user picked, also on later returns", async () => {
    const t = setup()
    t.rollover.select("2026-09-15")
    t.clock.today = TUE
    await t.rollover.returned()
    await t.rollover.returned()
    expect(t.shown).toEqual(["2026-09-15"])
  })

  it("leaves yesterday alone when the user went back to it from today", async () => {
    const t = setup()
    t.clock.today = TUE
    t.rollover.select(TUE)
    t.rollover.select(MON)
    await t.rollover.returned()
    expect(t.shown).toEqual([TUE, MON])
  })

  it("keeps a workout past midnight on its day, then moves once it is over", async () => {
    const t = setup(100 * HOUR)
    t.clock.today = TUE
    t.clock.now = 100 * HOUR + RECENT_SET_MS - 1
    await t.rollover.returned()
    expect(t.shown).toEqual([])
    t.clock.now += 1
    await t.rollover.returned()
    expect(t.shown).toEqual([TUE])
  })

  it("is not held by a set stamped in the future", async () => {
    const t = setup(200 * HOUR)
    t.clock.today = TUE
    await t.rollover.returned()
    expect(t.shown).toEqual([TUE])
  })

  it("waits for everything open to close", async () => {
    const t = setup()
    const a = t.rollover.hold()
    const b = t.rollover.hold()
    t.clock.today = TUE
    await t.rollover.returned()
    a()
    a() // A second call must not release b's hold.
    await vi.advanceTimersByTimeAsync(RELEASE_DELAY_MS)
    expect(t.shown).toEqual([])
    b()
    await vi.advanceTimersByTimeAsync(RELEASE_DELAY_MS - 1)
    expect(t.shown).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    expect(t.shown).toEqual([TUE])
  })

  it("closing something without a return to the app never moves the day", async () => {
    const t = setup()
    const release = t.rollover.hold()
    t.clock.today = TUE
    release()
    await vi.advanceTimersByTimeAsync(RELEASE_DELAY_MS)
    expect(t.shown).toEqual([])
  })

  it("holds when a popup opens while the last set is being read", async () => {
    const t = setup()
    t.clock.today = TUE
    const check = t.rollover.returned()
    const release = t.rollover.hold()
    await check
    expect(t.shown).toEqual([])
    release()
    await vi.advanceTimersByTimeAsync(RELEASE_DELAY_MS)
    expect(t.shown).toEqual([TUE])
  })

  it("does not override a day picked while the last set is being read", async () => {
    const t = setup()
    t.clock.today = TUE
    const check = t.rollover.returned()
    t.rollover.select("2026-09-15")
    await check
    expect(t.shown).toEqual(["2026-09-15"])
  })

  it("stays put when the read fails, and asks again on the next return", async () => {
    const t = setup()
    t.read.mockRejectedValueOnce(new Error("closed"))
    t.clock.today = TUE
    await t.rollover.returned()
    expect(t.shown).toEqual([])
    await t.rollover.returned()
    expect(t.shown).toEqual([TUE])
  })

  it("moves once when two returns overlap", async () => {
    const t = setup()
    t.clock.today = TUE
    await Promise.all([t.rollover.returned(), t.rollover.returned()])
    expect(t.shown).toEqual([TUE])
    expect(t.moved).toHaveBeenCalledTimes(1)
  })

  it("waits while signed out", async () => {
    const t = setup()
    t.rollover.setReader(null)
    t.clock.today = TUE
    await t.rollover.returned()
    expect(t.shown).toEqual([])
    t.rollover.setReader(t.read)
    await t.rollover.returned()
    expect(t.shown).toEqual([TUE])
  })
})

describe("holdWhileCovered", () => {
  it("holds from blur to focus and lets go on unmount", async () => {
    const listeners: Record<string, () => void> = {}
    const t = setup()
    const stop = holdWhileCovered(t.rollover, {
      isFocused: () => true,
      addListener: (event, listener) => {
        listeners[event] = listener
        return () => {}
      },
    })
    listeners.blur()
    listeners.blur()
    t.clock.today = TUE
    await t.rollover.returned()
    expect(t.shown).toEqual([])
    listeners.focus()
    await vi.advanceTimersByTimeAsync(RELEASE_DELAY_MS)
    expect(t.shown).toEqual([TUE])

    listeners.blur()
    stop()
    t.clock.today = "2026-09-23"
    await t.rollover.returned()
    expect(t.shown).toEqual([TUE, "2026-09-23"])
  })
})

describe("newestSetAt", () => {
  it("takes the newest logged set of any exercise and skips planned ones", () => {
    const at = (iso: string, is_planned = false) => ({ created_at: iso, is_planned })
    expect(
      newestSetAt({
        exercises: [
          { sets: [at("2026-09-21T23:10:00Z"), at("2026-09-22T09:00:00Z", true)] },
          { sets: [at("2026-09-21T22:00:00Z"), at("not a date")] },
        ],
      })
    ).toBe(Date.parse("2026-09-21T23:10:00Z"))
    expect(newestSetAt(null)).toBeNull()
    expect(newestSetAt({ exercises: [] })).toBeNull()
  })
})
