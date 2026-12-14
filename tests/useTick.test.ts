/**
 * The rest ticker's 10-per-second redraw (mobile/src/components/useTick.ts).
 * The set logger keeps a second ticker mounted inside its hidden empty state
 * so the crossfade can measure it; that copy must not tick until it is shown.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest"
const react = vi.hoisted(() => ({ cleanup: null as null | (() => void), renders: 0 }))
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: (initial: unknown) => [initial, () => { react.renders++ }],
  useEffect: (effect: () => void | (() => void)) => {
    react.cleanup?.()
    react.cleanup = effect() ?? null
  },
}))
import { useTick } from "../mobile/src/components/useTick"

beforeEach(() => {
  vi.useFakeTimers()
  react.cleanup = null
  react.renders = 0
})
afterEach(() => {
  react.cleanup?.()
  vi.useRealTimers()
})

it("does not redraw while not running", () => {
  useTick(false)
  vi.advanceTimersByTime(1000)
  expect(react.renders).toBe(0)
})

it("redraws every 100ms while running and stops on cleanup", () => {
  useTick(true)
  vi.advanceTimersByTime(1000)
  expect(react.renders).toBe(10)
  react.cleanup?.()
  react.cleanup = null
  vi.advanceTimersByTime(1000)
  expect(react.renders).toBe(10)
})
