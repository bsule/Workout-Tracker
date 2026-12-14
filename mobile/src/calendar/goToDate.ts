import { CommonActions } from "@react-navigation/native"

/**
 * Show `date` on the Today tab. The calendar is a tab inside Main and also a
 * screen pushed from an exercise's history (Main → ExerciseDetail →
 * CalendarDate). React Navigation 7's navigate pushes a new route unless the
 * target is the current one, so without `pop` the pushed calendar stacked a
 * second Main on top. With it, the stack goes back to the existing Main.
 */
export function goToDateAction(date: string) {
  return CommonActions.navigate("Main", { screen: "Today", params: { date } }, { pop: true })
}
