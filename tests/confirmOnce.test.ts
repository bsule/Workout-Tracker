/**
 * One confirm alert at a time (mobile/src/components/confirmOnce.ts). A fast
 * double tap on a button that asks first used to stack two alerts, and
 * confirming both ran the action twice: two cloud pushes against the daily
 * quota, two replace imports, two logouts.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

type Button = { text?: string; style?: string; onPress?: (value?: string) => void }
type Options = { cancelable?: boolean; onDismiss?: () => void }
const alerts = vi.hoisted(() => ({
  shown: [] as { title: string; buttons: Button[]; options?: Options }[],
}))
vi.mock("react-native", () => ({
  Alert: {
    alert: (title: string, _message: string, buttons: Button[], options?: Options) => {
      alerts.shown.push({ title, buttons, options })
    },
  },
}))

import { alertOnce, confirmOnce, createConfirmGate } from "../mobile/src/components/confirmOnce"

const press = (index: number, text: string) =>
  alerts.shown[index].buttons.find((b) => b.text === text)!.onPress?.()

beforeEach(() => {
  alerts.shown = []
})

describe("alertOnce", () => {
  it("shows one alert for a double tap", () => {
    const gate = createConfirmGate()
    const run = vi.fn()
    const buttons = [{ text: "Cancel", style: "cancel" as const }, { text: "Go", onPress: run }]
    expect(alertOnce(gate, "Sure?", "", buttons)).toBe(true)
    expect(alertOnce(gate, "Sure?", "", buttons)).toBe(false)
    expect(alerts.shown).toHaveLength(1)
  })

  it("runs the chosen button once and opens again afterwards", () => {
    const gate = createConfirmGate()
    const run = vi.fn()
    alertOnce(gate, "Sure?", "", [{ text: "Cancel", style: "cancel" }, { text: "Go", onPress: run }])
    press(0, "Go")
    expect(run).toHaveBeenCalledOnce()
    expect(alertOnce(gate, "Sure?", "", [{ text: "Go" }])).toBe(true)
  })

  it("a button with no handler (Cancel) still closes it", () => {
    const gate = createConfirmGate()
    alertOnce(gate, "Sure?", "", [{ text: "Cancel", style: "cancel" }])
    press(0, "Cancel")
    expect(alertOnce(gate, "Sure?", "", [{ text: "Cancel" }])).toBe(true)
  })

  it("dismissing it closes it and calls the caller's onDismiss", () => {
    const gate = createConfirmGate()
    const onDismiss = vi.fn()
    alertOnce(gate, "Sure?", "", [{ text: "Cancel" }], { cancelable: true, onDismiss })
    alerts.shown[0].options!.onDismiss!()
    expect(onDismiss).toHaveBeenCalledOnce()
    expect(alertOnce(gate, "Sure?", "", [{ text: "Cancel" }])).toBe(true)
  })

  it("separate gates do not block each other", () => {
    alertOnce(createConfirmGate(), "A", "", [{ text: "OK" }])
    expect(alertOnce(createConfirmGate(), "B", "", [{ text: "OK" }])).toBe(true)
  })
})

describe("confirmOnce", () => {
  it("resolves true when the user confirms", async () => {
    const gate = createConfirmGate()
    const answer = confirmOnce(gate, "Replace?", "", "Replace")
    press(0, "Replace")
    await expect(answer).resolves.toBe(true)
    expect(alerts.shown[0].buttons.find((b) => b.text === "Replace")?.style).toBe("destructive")
  })

  it("resolves false on Cancel and on dismiss", async () => {
    const gate = createConfirmGate()
    const cancelled = confirmOnce(gate, "Replace?", "", "Replace")
    press(0, "Cancel")
    await expect(cancelled).resolves.toBe(false)
    const dismissed = confirmOnce(gate, "Replace?", "", "Replace")
    alerts.shown[1].options!.onDismiss!()
    await expect(dismissed).resolves.toBe(false)
  })

  it("a second tap while the alert is up shows nothing and resolves false", async () => {
    const gate = createConfirmGate()
    const first = confirmOnce(gate, "Replace?", "", "Replace")
    await expect(confirmOnce(gate, "Replace?", "", "Replace")).resolves.toBe(false)
    expect(alerts.shown).toHaveLength(1)
    press(0, "Replace")
    await expect(first).resolves.toBe(true)
  })
})
