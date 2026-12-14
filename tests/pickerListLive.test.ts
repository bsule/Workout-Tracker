/**
 * When the preloaded exercise picker keeps its list current
 * (mobile/src/navigation/pickerListLive.ts). MainTabs preloads the picker, and
 * a preloaded screen stays mounted. Its list used to stay subscribed the whole
 * time, so a set logger opened from a Day card re-read up to 500 exercises
 * after every logged set.
 */
import { expect, it } from "vitest"
import { isPickerListLive } from "../mobile/src/navigation/pickerListLive"

const stack = (names: string[]) => ({
  index: names.length - 1,
  routes: names.map((name) => ({ name })),
})

it("is live while Main is on top, so the preloaded list is ready to open", () => {
  expect(isPickerListLive(stack(["Main"]))).toBe(true)
})

it("is live while the picker itself is on top", () => {
  expect(isPickerListLive(stack(["Main", "ExercisePicker"]))).toBe(true)
})

it("freezes while a set logger opened from a Day card is on top", () => {
  expect(isPickerListLive(stack(["Main", "SetLogger"]))).toBe(false)
})

it("freezes under the set logger it opened, until that removes it", () => {
  expect(isPickerListLive(stack(["Main", "ExercisePicker", "SetLogger"]))).toBe(false)
})

it("freezes under any other pushed screen", () => {
  expect(isPickerListLive(stack(["Main", "ExerciseDetail"]))).toBe(false)
  expect(isPickerListLive(stack(["Main", "GeneralSettings"]))).toBe(false)
})

it("stays live when the state is not known yet", () => {
  expect(isPickerListLive(undefined)).toBe(true)
})
