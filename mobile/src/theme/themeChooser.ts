import type { ThemeMode } from "./themeMode"

interface ThemeChooserDeps {
  store(mode: ThemeMode): Promise<void>
  show(mode: ThemeMode): void
  notify(): void
}

/**
 * The theme setting's tap handler. It tracks the chosen mode itself instead
 * of reading React state, which only changed after the storage write, so a
 * double tap no longer saves twice and shows two restart alerts.
 */
export function createThemeChooser(initial: ThemeMode, deps: ThemeChooserDeps) {
  let current = initial
  return async function choose(mode: ThemeMode) {
    if (mode === current) return
    const previous = current
    current = mode
    deps.show(mode)
    try {
      await deps.store(mode)
    } catch (error) {
      // Not saved: show the mode that is still stored, so a retry is a change.
      current = previous
      deps.show(previous)
      throw error
    }
    deps.notify()
  }
}
