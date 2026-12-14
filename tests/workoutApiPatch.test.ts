/**
 * Workout patches without a read-back (packages/engine-client/src/workout-api.ts).
 * patchWorkout read the whole workout back after every gym change, Start and
 * note, and no mobile caller used it. When the workout was deleted in between,
 * the read-back threw "Workout not found" and the user saw "Couldn't set gym"
 * for a write that had succeeded.
 */
import { expect, it } from "vitest"
import { EngineClient, type EngineTransport } from "../packages/engine-client/src/index"
import { WorkoutApi } from "../packages/engine-client/src/workout-api"

function harness() {
  const commands: Record<string, unknown>[] = []
  const reads: unknown[] = []
  let revision = 1
  const transport: EngineTransport = {
    query: async (q) => {
      reads.push(q)
      // The workout is gone by the time anything reads it.
      return { generation: 1, revision, data: null }
    },
    execute: async (id, _g, command) => {
      commands.push(command as Record<string, unknown>)
      return { command_id: id, generation: 1, revision: ++revision, result: null }
    },
    close: async () => {},
  }
  const client = new EngineClient(transport, 1, 1)
  const api = new WorkoutApi(client, "t", () => new Date("2026-12-13T10:00:00Z"))
  return { api, client, commands, reads }
}

it("updateWorkout sends the patch and reads nothing back", async () => {
  const h = harness()
  await expect(h.api.updateWorkout(4, { gym: "Garage" })).resolves.toBeUndefined()
  expect(h.commands).toEqual([{ op: "patch_workout", id: 4, patch: { gym: "Garage" } }])
  expect(h.reads).toEqual([])
  await h.client.close()
})

it("Start, finish and the session note send one command each and read nothing", async () => {
  const h = harness()
  await h.api.startPlannedWorkout(4)
  await h.api.finishWorkout(4)
  await h.api.setWorkoutNote(4, "  felt strong ")
  expect(h.commands).toEqual([
    { op: "patch_workout", id: 4, patch: { status: "active", started_at: "2026-12-13T10:00:00.000Z" } },
    { op: "patch_workout", id: 4, patch: { status: "done", finished_at: "2026-12-13T10:00:00.000Z" } },
    { op: "patch_workout", id: 4, patch: { notes: "felt strong" } },
  ])
  expect(h.reads).toEqual([])
  await h.client.close()
})

it("patchWorkout keeps its read-back for the web's localApi contract", async () => {
  const h = harness()
  await expect(h.api.patchWorkout(4, { gym: "Garage" })).rejects.toThrow("Workout not found")
  expect(h.reads).toEqual([{ kind: "workout", id: 4 }])
  await h.client.close()
})
