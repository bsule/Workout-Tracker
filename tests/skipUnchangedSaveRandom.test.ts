import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  configure, flushNow, flushOnHide, hydrate, replaceSnapshotFromBytes, runBatched, setStorageFactory, unload,
} from "@lift/core/store/persist"
import { serialize } from "@lift/core/store/blob"
import * as M from "@lift/core/store/mutations"
import { getState } from "@lift/core/store/store"
import { todayString } from "@lift/core/dates"
import { blankSnapshot, workout } from "./helpers/build"
import { memoryStorage, type MemoryStorage } from "./helpers/store"

/** Memory storage whose calls take a few turns, so edits can land in between,
 *  and that can fail a write or a log clear, or lose everything. */
function disk() {
  let base: MemoryStorage = memoryStorage()
  const turns = async () => { for (let i = 0; i < 3; i++) await null }
  const faults = { write: false, clear: false }
  return {
    faults,
    wipe() { base = memoryStorage() },
    async hasSnapshot() { await turns(); return base.hasSnapshot!() },
    async readSnapshot() { await turns(); return base.readSnapshot() },
    async writeSnapshot(bytes: Uint8Array) {
      await turns()
      if (faults.write) { faults.write = false; throw new Error("write failed") }
      await base.writeSnapshot(bytes)
    },
    // Appends and clears apply at the call, the order real adapters queue them.
    async appendPending(line: string) { await base.appendPending(line) },
    async readPending() { await turns(); return base.readPending() },
    async clearPending() {
      if (faults.clear) { faults.clear = false; throw new Error("clear failed") }
      await base.clearPending()
    },
  }
}

/** The data itself: not when it was encoded. */
function data() {
  const { exported_at: _, ...rest } = getState().snapshot
  return JSON.parse(JSON.stringify(rest))
}

function random(seed: number) {
  return (n: number) => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return Math.floor((seed / 4294967296) * n)
  }
}

async function session(seed: number) {
  const r = random(seed)
  const pick = <T,>(list: T[]): T | undefined => list[r(list.length)]
  const disks = [disk(), disk()]
  const path = (i: number) => `random-${seed}-${i}`
  setStorageFactory((p) => disks[p.endsWith("-1") ? 1 : 0])
  let account = 0
  /** Edits that skipped the log are lost by a kill until saved, by design. */
  let unlogged = false
  const history: string[] = []

  const open = async () => { configure(path(account)); await hydrate() }
  /** What each account held when it was last left. */
  const left: unknown[] = []
  const expectData = (want: unknown) => expect(data(), `seed ${seed}: ${history.join(", ")}`).toEqual(want)
  const reload = async () => {
    const want = data()
    configure("elsewhere-0")
    await open()
    expectData(want)
  }
  const settle = () => flushNow().catch(() => {})
  const save = async () => {
    await settle()
    disks[account].faults.write = disks[account].faults.clear = false
    await flushNow()
    unlogged = false
  }

  function edit() {
    const s = getState().snapshot
    const set = pick(s.sets)
    const exercise = pick(s.exercises)
    switch (r(8)) {
      case 0: M.createExercise({ name: `e${r(1000)}`, category: "chest" }); break
      case 1: if (exercise) M.patchExercise(exercise.id, { name: `p${r(1000)}` }); break
      case 2: M.updateSettings({ weight_unit: r(2) ? "kg" : "lb" }); break
      case 3: M.setDayNote("2026-01-01", r(4) ? `n${r(1000)}` : ""); break
      case 4: if (set) M.updateSet(set.id, { weight: 20 + r(200) }); break
      case 5: if (set) M.deleteSet(set.id); break
      default: {
        const w = M.createWorkout(todayString()).row
        const we = M.addExerciseToWorkout(w.id, 1)
        M.addSet(we.id, { weight: 20 + r(200), reps: 1 + r(12) })
      }
    }
  }

  async function step() {
    const kind = r(13)
    const d = disks[account]
    switch (kind) {
      case 0: case 1: case 2: history.push("edit"); edit(); break
      case 3: history.push("hide"); flushOnHide(); await flushNow().catch(() => {}); break
      case 4: history.push("hide twice"); flushOnHide(); flushOnHide(); await flushNow().catch(() => {}); break
      case 5: {
        history.push("edit during save")
        const saving = flushNow().catch(() => {})
        for (let i = r(12); i > 0; i--) await null
        edit()
        flushOnHide()
        await saving
        await settle()
        break
      }
      case 6: history.push("bulk edit"); await runBatched(edit); unlogged = true; break
      case 7: history.push("fail next"); d.faults[r(2) ? "write" : "clear"] = true; break
      case 8: {
        history.push("kill and reload")
        if (unlogged) await save()
        await reload()
        break
      }
      case 9: {
        history.push("switch")
        if (unlogged) await save()
        left[account] = data()
        account = 1 - account
        await open()
        if (left[account]) expectData(left[account])
        break
      }
      case 10: {
        history.push("replace")
        const next = blankSnapshot()
        next.workouts = [workout(1 + r(1000), "2026-10-01")]
        await replaceSnapshotFromBytes(await serialize(next)).catch(async () => {
          // The log is already cleared: the outgoing data is only in memory.
          unlogged = true
        })
        break
      }
      case 11: {
        history.push("clear storage, hide")
        d.wipe()
        flushOnHide()
        await flushNow().catch(async () => { await save() })
        // A failed log clear still counts: the snapshot itself was written.
        unlogged = false
        break
      }
      case 12: {
        history.push("unload")
        await save()
        const want = data()
        await unload()
        await open()
        expectData(want)
        break
      }
    }
  }

  await open()
  for (let i = 0; i < 60; i++) await step()

  for (account of [account, 1 - account]) {
    await open()
    await save()
    await reload()
  }
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  // Debounced and retry saves stay out of the way; hides stand in for them.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe("random save and reload sequences", () => {
  it("reload gives the last in-memory data", async () => {
    for (let seed = 1; seed <= 400; seed++) await session(seed)
  }, 60_000)
})
