type StackState = { index: number; routes: readonly { name: string }[] }

/**
 * Whether the exercise picker's list should follow every commit. MainTabs
 * keeps a preloaded picker mounted, so a live list was re-read after every
 * set logged in a set logger opened from a Day card. It stays live only while
 * Main or the picker itself is on top: Main is where the picker opens from, so
 * the list catches up there (one read) and is current before it opens.
 */
export function isPickerListLive(state: StackState | undefined): boolean {
  if (!state) return true
  const top = state.routes[state.index]?.name
  return top === "Main" || top === "ExercisePicker"
}
