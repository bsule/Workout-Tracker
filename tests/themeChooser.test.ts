/**
 * The theme picker in General settings (mobile/src/theme/themeChooser.ts).
 * It compared against React state that only updates after the storage write,
 * so a double tap wrote twice and showed "Restart required" twice.
 */
import { expect, it, vi } from "vitest"
import { createThemeChooser } from "../mobile/src/theme/themeChooser"

function deps() {
  return { store: vi.fn(async () => {}), show: vi.fn(), notify: vi.fn() }
}

it("a double tap on the same mode saves once and alerts once", async () => {
  const d = deps()
  const choose = createThemeChooser("dark", d)
  await Promise.all([choose("light"), choose("light")])
  expect(d.store).toHaveBeenCalledOnce()
  expect(d.notify).toHaveBeenCalledOnce()
  expect(d.show).toHaveBeenCalledWith("light")
})

it("shows the new mode before the save finishes", () => {
  const d = deps()
  d.store.mockReturnValue(new Promise(() => {}))
  void createThemeChooser("dark", d)("light")
  expect(d.show).toHaveBeenCalledWith("light")
})

it("picking the current mode does nothing", async () => {
  const d = deps()
  await createThemeChooser("dark", d)("dark")
  expect(d.store).not.toHaveBeenCalled()
  expect(d.notify).not.toHaveBeenCalled()
})

it("switching back and forth saves each change", async () => {
  const d = deps()
  const choose = createThemeChooser("dark", d)
  await choose("light")
  await choose("dark")
  expect(d.store.mock.calls).toEqual([["light"], ["dark"]])
})

it("a failed save puts the previous mode back and lets the user try again", async () => {
  const d = deps()
  d.store.mockRejectedValueOnce(new Error("disk full"))
  const choose = createThemeChooser("dark", d)
  await expect(choose("light")).rejects.toThrow("disk full")
  expect(d.show.mock.calls).toEqual([["light"], ["dark"]])
  expect(d.notify).not.toHaveBeenCalled()
  await choose("light")
  expect(d.store).toHaveBeenCalledTimes(2)
  expect(d.notify).toHaveBeenCalledOnce()
})
