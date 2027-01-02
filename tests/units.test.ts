import { describe, it, expect } from "vitest"
import {
  fromKg,
  toKg,
  roundForDisplay,
  formatWeight,
  weightStep,
  weightStepPatch,
  checkWeightStep,
  weightKey,
} from "@lift/core/units"
import { stepNumericValue, weightFieldValue } from "@lift/core/setLogger"

describe("units: fromKg", () => {
  it("returns the value unchanged in kg", () => {
    expect(fromKg(100, "kg")).toBe(100)
  })

  it("converts kg to lb", () => {
    expect(fromKg(100, "lb")).toBeCloseTo(220.462, 2)
  })

  it("treats null/undefined as 0", () => {
    expect(fromKg(null, "kg")).toBe(0)
    expect(fromKg(undefined, "lb")).toBe(0)
  })

  it("treats non-finite as 0", () => {
    expect(fromKg(NaN, "kg")).toBe(0)
    expect(fromKg(Infinity, "lb")).toBe(0)
  })
})

describe("units: toKg", () => {
  it("returns the value unchanged in kg", () => {
    expect(toKg(60, "kg")).toBe(60)
  })

  it("converts lb to kg", () => {
    expect(toKg(220.462, "lb")).toBeCloseTo(100, 2)
  })

  it("treats non-finite as 0", () => {
    expect(toKg(NaN, "lb")).toBe(0)
  })

  it("round-trips kg -> lb -> kg", () => {
    const kg = 142.5
    expect(toKg(fromKg(kg, "lb"), "lb")).toBeCloseTo(kg, 6)
  })
})

describe("units: roundForDisplay", () => {
  it("rounds to one decimal", () => {
    expect(roundForDisplay(2.449, "kg")).toBe(2.4)
    expect(roundForDisplay(2.45, "kg")).toBe(2.5)
  })

  it("treats non-finite as 0", () => {
    expect(roundForDisplay(NaN, "lb")).toBe(0)
  })
})

describe("units: formatWeight", () => {
  it("renders a hyphen for null (cardio)", () => {
    expect(formatWeight(null, "kg")).toBe("-")
  })

  it("drops the decimal for whole numbers", () => {
    expect(formatWeight(100, "kg")).toBe("100")
  })

  it("keeps one decimal for fractional values", () => {
    expect(formatWeight(2.5, "kg")).toBe("2.5")
  })

  it("converts to lb before formatting", () => {
    // 100 kg -> 220.46 lb -> rounded to 220.5
    expect(formatWeight(100, "lb")).toBe("220.5")
  })

  it("renders 0 (not em-dash) for an actual zero weight", () => {
    expect(formatWeight(0, "kg")).toBe("0")
  })
})

describe("units: weightStep", () => {
  it("keeps one number per unit, and falls back to the unit's default", () => {
    const both = { weight_step_lb: 2.5, weight_step_kg: 1.25 }
    expect(weightStep({ weight_unit: "lb", ...both })).toBe(2.5)
    expect(weightStep({ weight_unit: "kg", ...both })).toBe(1.25)
    expect(weightStep({ weight_unit: "kg", weight_step_lb: 10 })).toBe(2.5)
    expect(weightStep({ weight_unit: "lb" })).toBe(5)
    expect(weightStep({ weight_unit: "lb", weight_step_lb: 0 })).toBe(5)
  })

  it("stores a step under its own unit", () => {
    expect(weightStepPatch("lb", 2.5)).toEqual({ weight_step_lb: 2.5 })
    expect(weightStepPatch("kg", 1)).toEqual({ weight_step_kg: 1 })
  })

  it("takes any typed number, with a dot or a comma", () => {
    expect(checkWeightStep("2.5")).toEqual({ step: 2.5 })
    expect(checkWeightStep(" 2,5 ")).toEqual({ step: 2.5 })
    expect(checkWeightStep(".5")).toEqual({ step: 0.5 })
    expect(checkWeightStep("7")).toEqual({ step: 7 })
    for (const bad of ["", "0", "0.001", "-5", "abc", "1.2.3", "101"]) {
      expect(checkWeightStep(bad)).toHaveProperty("error")
    }
  })
})

describe("units: quarter weights", () => {
  it("shows a 1.25 step exactly in both units, and rounds the rest", () => {
    expect(formatWeight(61.25, "kg")).toBe("61.25")
    expect(formatWeight(toKg(136.25, "lb"), "lb")).toBe("136.25")
    expect(weightFieldValue(61.25, "kg", false)).toBe(61.25)
    expect(formatWeight(61.234, "kg")).toBe("61.2")
    expect(formatWeight(100, "lb")).toBe("220.5")
  })

  it("shows and reloads exactly what a +/- step saved, for every step to two decimals", () => {
    for (const unit of ["kg", "lb"] as const) {
      for (const step of [0.01, 0.05, 0.25, 0.75, 1.1, 1.13, 1.25, 2.5, 5]) {
        for (const start of [0, 45.3, 61.2, 220.5]) {
          let shown = start
          for (let i = 1; i <= 40; i++) {
            const next = stepNumericValue(shown, step, 0)
            const stored = toKg(next, unit)
            expect(formatWeight(stored, unit)).toBe(String(next))
            shown = weightFieldValue(stored, unit, false)
          }
          expect(shown).toBe(Math.round((start + 40 * step) * 100) / 100)
        }
      }
    }
  })
})

describe("units: weightKey", () => {
  it("collapses the float noise a FitNotes kg column leaves behind", () => {
    // FitNotes writes the kg column at two decimals. The app converts the same
    // lb value to a long float. Both render as the same weight, so they must
    // compare as the same weight.
    for (const lb of [95, 110, 125, 135, 225]) {
      const typed = toKg(lb, "lb")
      const imported = Math.round(typed * 100) / 100
      expect(formatWeight(typed, "lb")).toBe(formatWeight(imported, "lb"))
      expect(weightKey(typed)).toBe(weightKey(imported))
    }
  })

  it("keeps genuinely different weights apart", () => {
    // The smallest real plate increment is 0.25 kg — far above the 0.01 grid.
    expect(weightKey(60)).toBeLessThan(weightKey(60.25))
    expect(weightKey(toKg(135, "lb"))).toBeLessThan(weightKey(toKg(137.5, "lb")))
  })

  it("is monotonic and returns 0 for a missing weight", () => {
    expect(weightKey(null)).toBe(0)
    expect(weightKey(undefined)).toBe(0)
    expect(weightKey(NaN)).toBe(0)
    expect(weightKey(100)).toBeGreaterThan(weightKey(99.9))
  })
})
