import { describe, expect, it } from "vitest"
import { darkColors, lightColors } from "../mobile/src/theme/themeColors"
import { withAlpha } from "../mobile/src/theme/theme"

// The fills withAlpha replaced were typed in by hand from the dark palette.
// Dark mode is the reference, so these must come out exactly as they were.
describe("withAlpha", () => {
  it("gives dark mode the fills it had before", () => {
    expect(withAlpha(darkColors.secondary, 0.18)).toBe("rgba(62,230,192,0.18)")
    expect(withAlpha(darkColors.secondary, 0.35)).toBe("rgba(62,230,192,0.35)")
    expect(withAlpha(darkColors.destructive, 0.14)).toBe("rgba(239,68,68,0.14)")
    expect(withAlpha(darkColors.destructive, 0.1)).toBe("rgba(239,68,68,0.1)")
    expect(withAlpha(darkColors.gold, 0.05)).toBe("rgba(250,204,21,0.05)")
  })

  it("follows the light palette", () => {
    expect(withAlpha(lightColors.secondary, 0.18)).toBe("rgba(13,148,136,0.18)")
    expect(withAlpha(lightColors.destructive, 0.14)).toBe("rgba(220,38,38,0.14)")
  })
})
