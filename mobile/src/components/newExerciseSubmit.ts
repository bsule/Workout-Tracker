import type { Exercise } from "@lift/core"

interface SubmitUi {
  setSubmitting(on: boolean): void
  setError(message: string | null): void
  onCreated(exercise: Exercise): void
}

/**
 * The new-exercise form's Create action. One create per form: after a
 * success a second tap does nothing, because the engine does not dedupe names
 * and it would make a duplicate. The spinner still stops after the hand-off,
 * in case navigation declined it; the form keeps the button off itself. A
 * failure turns it back on so the user can fix the name and retry.
 */
export function createExerciseSubmit(ui: SubmitUi) {
  let state: "idle" | "running" | "done" = "idle"
  return async function submit(create: () => Promise<Exercise>) {
    if (state !== "idle") return
    state = "running"
    ui.setSubmitting(true)
    ui.setError(null)
    let created: Exercise
    try {
      created = await create()
    } catch (e) {
      state = "idle"
      ui.setError(e instanceof Error && e.message ? e.message : "Failed to create exercise")
      ui.setSubmitting(false)
      return
    }
    state = "done"
    ui.onCreated(created)
    ui.setSubmitting(false)
  }
}
