/**
 * "Go to date" on the calendar (mobile/src/calendar/goToDate.ts). The
 * calendar is both a tab inside Main and a screen pushed from an exercise's
 * history (Main → ExerciseDetail → CalendarDate). React Navigation 7's
 * navigate pushes a new route unless the target is the current one, so a
 * plain navigate("Main") from the pushed calendar mounted a second copy of
 * the whole tab app on top. The action under test must go back to the
 * existing Main instead.
 */
import { describe, expect, it, vi } from "vitest"
import { CommonActions, StackRouter, type StackNavigationState, type ParamListBase } from "@react-navigation/routers"

vi.mock("@react-navigation/native", async () => ({
  CommonActions: (await import("@react-navigation/routers")).CommonActions,
}))

import { goToDateAction } from "../mobile/src/calendar/goToDate"

const routeNames = ["Main", "ExerciseDetail", "CalendarDate"]
const router = StackRouter({})
const options = { routeNames, routeParamList: {}, routeGetIdList: {} }

function stack(names: string[]): StackNavigationState<ParamListBase> {
  return {
    stale: false,
    type: "stack",
    key: "root",
    routeNames,
    index: names.length - 1,
    preloadedRoutes: [],
    routes: names.map((name, i) => ({ key: `${name}-${i}`, name })),
  }
}

describe("go to date from the calendar", () => {
  it("a plain navigate from the pushed calendar stacks a second Main (the bug)", () => {
    const next = router.getStateForAction(
      stack(["Main", "ExerciseDetail", "CalendarDate"]),
      CommonActions.navigate("Main", { screen: "Today", params: { date: "2026-12-01" } }),
      options
    ) as StackNavigationState<ParamListBase>
    expect(next.routes.map((r) => r.name)).toEqual(["Main", "ExerciseDetail", "CalendarDate", "Main"])
  })

  it("from the pushed calendar it pops back to the existing Main with the date", () => {
    const next = router.getStateForAction(
      stack(["Main", "ExerciseDetail", "CalendarDate"]),
      goToDateAction("2026-12-01"),
      options
    ) as StackNavigationState<ParamListBase>
    expect(next.routes.map((r) => r.key)).toEqual(["Main-0"])
    expect(next.routes[0].params).toEqual({ screen: "Today", params: { date: "2026-12-01" } })
  })

  it("from the Calendar tab it stays on the one Main", () => {
    const next = router.getStateForAction(stack(["Main"]), goToDateAction("2026-12-01"), options) as
      StackNavigationState<ParamListBase>
    expect(next.routes.map((r) => r.key)).toEqual(["Main-0"])
    expect(next.routes[0].params).toEqual({ screen: "Today", params: { date: "2026-12-01" } })
  })
})
