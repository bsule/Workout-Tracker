/**
 * The rest ticker's redraw (mobile/src/components/useTick.ts and watchElapsed
 * in @lift/core/format, which the web ticker calls too): one redraw per change
 * of the whole-second count, showing the same text as the old 100ms interval.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest"
// One hook instance: the state setter redraws, and the effect reruns only when
// its deps change, as React does.
const react = vi.hoisted(() => ({
  redraw: () => {},
  deps: null as null | unknown[],
  cleanup: undefined as void | (() => void),
}))
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: (initial: unknown) => [initial, () => react.redraw()],
  useEffect: (effect: () => void | (() => void), deps: unknown[]) => {
    if (react.deps && deps.every((d, i) => Object.is(d, react.deps![i]))) return
    react.cleanup?.()
    react.deps = deps
    react.cleanup = effect()
  },
}))
import { elapsedS, formatElapsed, TICKER_HIDE_AFTER_S } from "@lift/core/format"
import { useTick } from "../mobile/src/components/useTick"

const T0 = Date.parse("2026-03-01T10:00:00.000Z")

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(T0)
  react.deps = null
  react.cleanup = undefined
})
afterEach(() => {
  react.cleanup?.()
  vi.useRealTimers()
})

/** The text the line should show at `now`: null once past the cutoff. */
function textAt(anchor: number, now: number) {
  const s = elapsedS(anchor, now)
  return s <= TICKER_HIDE_AFTER_S ? formatElapsed(s) : null
}

/** A ticker line driven by the real hook. */
function ticker(anchorMs: number, running = true) {
  const line = { anchor: anchorMs, running, text: null as string | null, redraws: 0, render }
  function render() {
    const s = elapsedS(line.anchor)
    const shown = s <= TICKER_HIDE_AFTER_S
    line.text = shown ? formatElapsed(s) : null
    useTick(line.running && shown, line.anchor, s)
  }
  react.redraw = () => {
    line.redraws++
    render()
  }
  render()
  return line
}

it("redraws once per second, just after the second turns", () => {
  const line = ticker(T0 - 400)
  vi.advanceTimersByTime(599)
  expect(line.redraws).toBe(0)
  vi.advanceTimersByTime(2)
  expect([line.redraws, line.text]).toEqual([1, "1s"])
  vi.advanceTimersByTime(9_000)
  expect([line.redraws, line.text]).toEqual([10, "10s"])
})

it("wakes once a second, even for an anchor far ahead of the clock", () => {
  const spy = vi.spyOn(globalThis, "setTimeout")
  const line = ticker(T0 + 60_000)
  vi.advanceTimersByTime(10_000)
  expect(spy.mock.calls.length).toBeLessThanOrEqual(11)
  expect(spy.mock.calls.every((c) => (c[1] as number) <= 1000)).toBe(true)
  expect(line.redraws).toBe(0)
  spy.mockRestore()
})

it("does not tick while not running, and stops on cleanup", () => {
  const hidden = ticker(T0, false)
  expect(vi.getTimerCount()).toBe(0)
  hidden.running = true
  hidden.render()
  vi.advanceTimersByTime(2_500)
  expect(hidden.redraws).toBe(2)
  react.cleanup?.()
  expect(vi.getTimerCount()).toBe(0)
})

it("re-aims when a timeout reads the old second", () => {
  const line = ticker(T0)
  // The wall clock steps back 5ms, so the timeout aimed at T0 + 1000 is early.
  vi.advanceTimersByTime(500)
  vi.setSystemTime(Date.now() - 5)
  vi.advanceTimersByTime(501)
  expect(line.redraws).toBe(0)
  vi.advanceTimersByTime(10)
  expect([line.redraws, line.text]).toEqual([1, "1s"])
})

it("holds 0s for an anchor ahead of the clock", () => {
  const line = ticker(T0 + 3_000)
  vi.advanceTimersByTime(3_999)
  expect([line.redraws, line.text]).toEqual([0, "0s"])
  vi.advanceTimersByTime(2)
  expect([line.redraws, line.text]).toEqual([1, "1s"])
})

it("shuts just after the cutoff and then stops ticking", () => {
  const line = ticker(T0 - TICKER_HIDE_AFTER_S * 1000)
  expect(line.text).toBe("30m 0s")
  vi.advanceTimersByTime(1_100)
  expect([line.redraws, line.text]).toEqual([1, null])
  expect(vi.getTimerCount()).toBe(0)
})

it("matches the 100ms interval over 31 minutes of stalls, clock changes and new anchors", () => {
  // Timers run on their own clock, as on a device: a stall moves both clocks
  // and overdue timers then fire once, a clock change moves only Date.now().
  vi.useRealTimers()
  let mono = 0
  let wall = T0
  let id = 0
  const timers = new Map<number, { at: number; every?: number; run: () => void }>()
  const add = (run: () => void, ms: number, every?: number) => {
    timers.set(++id, { at: mono + Math.max(1, ms), every, run })
    return id
  }
  vi.spyOn(Date, "now").mockImplementation(() => wall)
  vi.stubGlobal("setTimeout", (run: () => void, ms: number) => add(run, ms))
  vi.stubGlobal("setInterval", (run: () => void, ms: number) => add(run, ms, ms))
  vi.stubGlobal("clearTimeout", (i: number) => timers.delete(i))
  vi.stubGlobal("clearInterval", (i: number) => timers.delete(i))
  const advance = (ms: number) => {
    const end = mono + ms
    for (;;) {
      let next: number | undefined
      for (const [i, t] of timers) {
        if (t.at <= end && (next === undefined || t.at < timers.get(next)!.at)) next = i
      }
      if (next === undefined) break
      const t = timers.get(next)!
      const at = Math.max(mono, t.at)
      wall += at - mono
      mono = at
      if (t.every) t.at = mono + t.every
      else timers.delete(next)
      t.run()
    }
    wall += end - mono
    mono = end
  }

  for (let seed = 1; seed <= 4; seed++) {
    let x = seed * 2654435761
    const random = (n: number) => {
      x = (x * 1103515245 + 12345) % 2147483648
      return Math.floor((x / 2147483648) * n)
    }
    wall = T0
    react.deps = null
    const line = ticker(T0 - random(1000))
    // The replaced code: redraw every 100ms and read the clock.
    let old: string | null = line.text
    let oldRedraws = 0
    const interval = setInterval(() => {
      if (old === null) return
      oldRedraws++
      old = textAt(line.anchor, Date.now())
    }, 100)
    let changes = 0
    let last = line.text
    let unsettled = 0
    let checked = 0
    // Collected, not asserted one by one: 300,000 expect() calls time out on CI.
    const mismatches: object[] = []
    for (let step = 0; step < (31 * 60_000) / 50; step++) {
      const event = random(1500)
      // A stall or a suspended app: overdue timers fire as soon as it ends.
      if (event === 0) {
        const ms = 200 + random(5_000)
        mono += ms
        wall += ms
        advance(0)
        unsettled = Math.max(unsettled, 2)
      }
      // The device clock changes, either way: up to 1s to be noticed.
      if (event === 1) {
        wall += random(20_000) - 10_000
        unsettled = 21
      }
      // Reset, a newly saved set, or one synced from a clock running fast.
      if (event === 2 || old === null) {
        line.anchor = Date.now() + random(3_000) - (random(4) === 0 ? 1_795_000 : 0)
        line.render()
        old = textAt(line.anchor, Date.now())
        unsettled = 0
      }
      advance(50)
      if (line.text !== last) changes++
      last = line.text
      if (unsettled > 0 && --unsettled > 0) continue
      const allowed = [textAt(line.anchor, Date.now()), textAt(line.anchor, Date.now() - 101)]
      // A line past the cutoff stops ticking, old and new alike, so it stays
      // shut even if the clock then goes back. Otherwise each shows the count
      // of now or of 100ms ago.
      if (line.text !== null || old !== null) {
        if (!allowed.includes(line.text) || !allowed.includes(old)) {
          mismatches.push({ step, allowed, line: line.text, old })
        }
      }
      checked++
    }
    clearInterval(interval)
    react.cleanup?.()
    react.cleanup = undefined
    expect(mismatches).toEqual([])
    expect(checked).toBeGreaterThan(30_000)
    expect(line.redraws).toBeLessThanOrEqual(changes)
    expect(oldRedraws).toBeGreaterThan(line.redraws * 8)
  }
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
