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
    current = mode
    deps.show(mode)
    await deps.store(mode)
    deps.notify()
  }
}
