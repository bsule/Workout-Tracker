import { describe, expect, it, vi } from "vitest"
import { getReturnRouteKey, prepareScreenReturn, subscribeScreenReturn } from "../mobile/src/store/focusedStore"

describe("screen return registry", () => {
  it("targets the selected tab or exact pushed calendar instance before and after a pop", () => {
    const main = { key: "main", state: { index: 1, routes: [{ key: "today" }, { key: "calendar-tab" }, { key: "exercises" }] } }
    expect(getReturnRouteKey({ index: 1, routes: [main, { key: "logger" }] }, "logger")).toBe("calendar-tab")
    expect(getReturnRouteKey({ index: 0, routes: [main] }, "logger")).toBe("calendar-tab")
    expect(getReturnRouteKey({ index: 2, routes: [main, { key: "calendar-pushed" }, { key: "logger" }] }, "logger")).toBe("calendar-pushed")
    expect(getReturnRouteKey({ index: 1, routes: [main, { key: "calendar-pushed" }] }, "logger")).toBe("calendar-pushed")
    expect(getReturnRouteKey({ index: 0, routes: [main] }, "main")).toBeUndefined()
    expect(getReturnRouteKey(undefined, "logger")).toBeUndefined()
    expect(getReturnRouteKey({ routes: [{ state: { routes: [{}] } }, { key: "logger" }] }, "logger")).toBeUndefined()
  })

  it("an explicit return route wins over the one worked out from the state", () => {
    const main = { key: "main", state: { index: 0, routes: [{ key: "today" }] } }
    expect(getReturnRouteKey({ index: 1, routes: [main, { key: "logger" }] }, "logger", "calendar-tab")).toBe("calendar-tab")
  })

  it("refreshes only the matching route, and stops after unsubscribing", () => {
    const calendar = vi.fn()
    const today = vi.fn()
    const off = subscribeScreenReturn("calendar-tab", calendar)
    const offToday = subscribeScreenReturn("today", today)
    prepareScreenReturn("calendar-tab")
    prepareScreenReturn(undefined)
    expect(calendar).toHaveBeenCalledTimes(1)
    expect(today).not.toHaveBeenCalled()
    off()
    prepareScreenReturn("calendar-tab")
    expect(calendar).toHaveBeenCalledTimes(1)
    offToday()
  })
})
