/**
 * The new-exercise form's Create button (mobile/src/components/newExerciseSubmit.ts).
 * It used to turn itself back on in `finally`, after a successful create had
 * already handed off to navigation, so a second tap created a duplicate.
 */
import { describe, expect, it, vi } from "vitest"
import { createExerciseSubmit } from "../mobile/src/components/newExerciseSubmit"

function ui() {
  return { setSubmitting: vi.fn(), setError: vi.fn(), onCreated: vi.fn() }
}

describe("Create exercise", () => {
  it("after a successful create the button stays off and a second tap creates nothing", async () => {
    const u = ui()
    const create = vi.fn(async () => ({ id: 9, name: "Row" }))
    const submit = createExerciseSubmit(u)
    await submit(create)
    await submit(create)
    expect(create).toHaveBeenCalledOnce()
    expect(u.onCreated).toHaveBeenCalledOnce()
    expect(u.onCreated).toHaveBeenCalledWith({ id: 9, name: "Row" })
    expect(u.setSubmitting.mock.calls).toEqual([[true]])
  })

  it("a double tap during the create sends one create", async () => {
    const u = ui()
    let finish!: (ex: { id: number }) => void
    const create = vi.fn(() => new Promise<{ id: number }>((r) => { finish = r }))
    const submit = createExerciseSubmit(u)
    const first = submit(create)
    const second = submit(create)
    finish({ id: 1 })
    await Promise.all([first, second])
    expect(create).toHaveBeenCalledOnce()
    expect(u.onCreated).toHaveBeenCalledOnce()
  })

  it("a failed create shows the error and lets the user try again", async () => {
    const u = ui()
    const create = vi.fn()
      .mockRejectedValueOnce(new Error("Name taken"))
      .mockResolvedValueOnce({ id: 2 })
    const submit = createExerciseSubmit(u)
    await submit(create)
    expect(u.setError).toHaveBeenLastCalledWith("Name taken")
    expect(u.setSubmitting).toHaveBeenLastCalledWith(false)
    await submit(create)
    expect(create).toHaveBeenCalledTimes(2)
    expect(u.onCreated).toHaveBeenCalledWith({ id: 2 })
  })
})
