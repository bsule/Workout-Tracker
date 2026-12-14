/**
 * The set logger reads its workout by date, or by id when it has no date
 * (mobile/src/setLogger/workoutQueries.ts). Hooks cannot be called
 * conditionally, so the one it does not use is still mounted. It used to be
 * turned off with `active: false`, which still reads once while covered: every
 * logger opened with a date read `workout:0` for nothing.
 */
import { expect, it, vi } from "vitest"
const hooks = vi.hoisted(() => ({ stops: [] as (() => void)[] }))
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useCallback: (fn: unknown) => fn,
  useSyncExternalStore: (subscribe: (fn: () => void) => () => void, snapshot: () => unknown) => {
    hooks.stops.push(subscribe(() => {}))
    return snapshot()
  },
}))
import { useEngineQuery } from "../packages/engine-client/src/react"
import { EngineClient } from "../packages/engine-client/src/index"
import { loggerWorkoutQueries } from "../mobile/src/setLogger/workoutQueries"

function harness() {
  const kinds: string[] = []
  const query = vi.fn(async (q: { kind: string }) => {
    kinds.push(q.kind)
    return { generation: 1, revision: 0, data: null }
  })
  const client = new EngineClient({ query, execute: vi.fn(), close: async () => {} } as never, 1)
  function mount(screen: { active: boolean }, dayDate: string | null, resolvedId: number | null) {
    const q = loggerWorkoutQueries(screen, dayDate, resolvedId)
    useEngineQuery(client, `workout_by_date:${q.date}`, { kind: "workout_by_date", date: q.date }, q.byDate)
    useEngineQuery(client, `workout:${q.workoutId}`, { kind: "workout", id: q.workoutId }, q.byId)
  }
  return { client, kinds, mount }
}

it("with a date, reads only the day's workout", async () => {
  for (const active of [true, false]) {
    const h = harness()
    h.mount({ active }, "2026-12-01", 5)
    await vi.waitFor(() => expect(h.kinds).toContain("workout_by_date"))
    await new Promise((r) => setTimeout(r, 0))
    expect(h.kinds).toEqual(["workout_by_date"])
    for (const stop of hooks.stops.splice(0)) stop()
    await h.client.close()
  }
})

it("with no date, reads only the workout by id", async () => {
  const h = harness()
  h.mount({ active: true }, null, 5)
  await vi.waitFor(() => expect(h.kinds).toContain("workout"))
  await new Promise((r) => setTimeout(r, 0))
  expect(h.kinds).toEqual(["workout"])
  for (const stop of hooks.stops.splice(0)) stop()
  await h.client.close()
})

it("with no date and nothing resolved yet, reads nothing", async () => {
  const h = harness()
  h.mount({ active: true }, null, null)
  await new Promise((r) => setTimeout(r, 0))
  expect(h.kinds).toEqual([])
  for (const stop of hooks.stops.splice(0)) stop()
  await h.client.close()
})
