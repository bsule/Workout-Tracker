import "fake-indexeddb/auto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { RecoveryStorage } from "../frontend/lib/store/storage/recovery"
import { IdbStorage } from "../frontend/lib/store/storage/idb"
import { configure, hydrate, replaceSnapshotFromBytes, setStorageFactory, snapshotStats, unload } from "@lift/core/store/persist"
import { parse, serialize } from "@lift/core/store/blob"
import { getState, markHydrated } from "@lift/core/store/store"
import { blankSnapshot, workout } from "./helpers/build"
import { memoryStorage } from "./helpers/store"
import { restoreFromSlot } from "../frontend/lib/store/restorePoints"

const active = vi.hoisted(() => ({ storage: null as unknown }))
vi.mock("../frontend/lib/store/storage", () => ({ getActiveWebStorage: () => active.storage }))

function snap(id: number) {
  const s = blankSnapshot()
  s.workouts = [workout(id, `2026-10-${String(id).padStart(2, "0")}`)]
  return s
}
async function workoutId(bytes: Uint8Array | null) {
  return bytes ? (await parse(bytes)).snapshot.workouts[0]?.id : null
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-10-14T12:00:00Z"))
})
afterEach(async () => { await unload(); vi.useRealTimers(); vi.restoreAllMocks() })

describe("browser restore points", () => {
  it("keeps previous and daily copies across adapter instances, isolated per account", async () => {
    const a = new RecoveryStorage("account-a", new IdbStorage("account-a"))
    await a.writeSnapshot(await serialize(snap(1)), snapshotStats(snap(1)))
    vi.setSystemTime(new Date("2026-10-14T13:00:00Z"))
    await a.writeSnapshot(await serialize(snap(2)), snapshotStats(snap(2)))
    vi.setSystemTime(new Date("2026-10-14T14:00:00Z"))
    await a.writeSnapshot(await serialize(snap(3)), snapshotStats(snap(3)))
    const reopened = new RecoveryStorage("account-a", new IdbStorage("account-a"))
    expect(await workoutId(await reopened.readSlot("previous"))).toBe(2)
    expect(await workoutId(await reopened.readSlot("daily"))).toBe(1)
    expect((await reopened.list()).previous?.workouts).toBe(1)
    expect(await new RecoveryStorage("account-b", memoryStorage()).list()).toEqual({})
  })

  it("saves the in-memory outgoing data before cloud replacement, including unflushed edits", async () => {
    const storage = new RecoveryStorage("cloud", memoryStorage())
    setStorageFactory(() => storage)
    configure("cloud")
    await storage.writeSnapshot(await serialize(snap(1)), snapshotStats(snap(1)))
    markHydrated(snap(2))
    await storage.appendPending('{"op":"not-yet-flushed"}')
    await replaceSnapshotFromBytes(await serialize(snap(3)))
    expect(await workoutId(await storage.readSlot("undo"))).toBe(2)
    expect(await storage.readPending()).toEqual([])
    expect(getState().snapshot.workouts[0].id).toBe(3)
  })

  it("aborts replacement without changing current data or the crash log if undo cannot be saved", async () => {
    const base = memoryStorage()
    const storage = new RecoveryStorage("failed-undo", base)
    setStorageFactory(() => storage)
    configure("failed-undo")
    markHydrated(snap(1))
    await storage.writeSnapshot(await serialize(snap(1)), snapshotStats(snap(1)))
    await storage.appendPending("pending")
    vi.spyOn(storage, "saveUndo").mockRejectedValue(new Error("disk full"))
    await expect(replaceSnapshotFromBytes(await serialize(snap(2)))).rejects.toThrow("disk full")
    expect(getState().snapshot.workouts[0].id).toBe(1)
    expect(await workoutId(await base.readSnapshot())).toBe(1)
    expect(await storage.readPending()).toEqual(["pending"])
  })

  it("restores a daily copy without rotating it away and preserves the original undo on repeated restores", async () => {
    const storage = new RecoveryStorage("restore", memoryStorage())
    setStorageFactory(() => storage)
    configure("restore")
    await storage.writeSnapshot(await serialize(snap(1)), snapshotStats(snap(1)))
    vi.setSystemTime(new Date("2026-10-14T13:00:00Z"))
    await storage.writeSnapshot(await serialize(snap(2)), snapshotStats(snap(2)))
    const daily = (await storage.readSlot("daily"))!
    markHydrated(snap(3))
    vi.setSystemTime(new Date("2026-10-16T13:00:00Z"))
    await storage.restoring(() => replaceSnapshotFromBytes(daily))
    expect(await workoutId(await storage.readSlot("undo"))).toBe(3)
    expect(await workoutId(await storage.readSlot("daily"))).toBe(1)
    await storage.restoring(() => replaceSnapshotFromBytes(daily), "keep")
    expect(await workoutId(await storage.readSlot("undo"))).toBe(3)
  })

  it("recovers a damaged current snapshot without rotating the damaged bytes into previous", async () => {
    const base = memoryStorage()
    const storage = new RecoveryStorage("corrupt", base)
    await storage.writeSnapshot(await serialize(snap(1)), snapshotStats(snap(1)))
    await storage.writeSnapshot(await serialize(snap(2)), snapshotStats(snap(2)))
    await base.writeSnapshot(new Uint8Array([1, 2, 3]))
    setStorageFactory(() => storage)
    configure("corrupt")
    vi.spyOn(console, "error").mockImplementation(() => {})
    await hydrate()
    expect(getState().snapshot.workouts[0].id).toBe(1)
    expect(await workoutId(await storage.readSnapshot())).toBe(1)
    expect(await workoutId(await storage.readSlot("previous"))).toBe(1)
  })

  it("keeps a committed recovery copy if the main snapshot write fails", async () => {
    const base = memoryStorage()
    const storage = new RecoveryStorage("failed-main", base)
    await storage.writeSnapshot(await serialize(snap(1)), snapshotStats(snap(1)))
    vi.spyOn(base, "writeSnapshot").mockRejectedValueOnce(new Error("write failed"))
    await expect(storage.writeSnapshot(await serialize(snap(2)), snapshotStats(snap(2)))).rejects.toThrow("write failed")
    expect(await workoutId(await storage.readSnapshot())).toBe(1)
    expect(await workoutId(await storage.readSlot("previous"))).toBe(1)
  })

  it("never moves a copy younger than a day into the daily slot once there is one", async () => {
    const storage = new RecoveryStorage("daily-age", memoryStorage())
    const savedAt = new Map<number, number>()
    const start = Date.parse("2026-10-01T08:00:00Z")
    let id = 0
    // Four days of use: a save every 40 minutes, with nights off.
    for (let minutes = 0; minutes < 4 * 1440; minutes += 40) {
      if (minutes % 1440 >= 900) continue
      const now = start + minutes * 60_000
      vi.setSystemTime(now)
      id++
      savedAt.set(id, now)
      const s = blankSnapshot()
      s.workouts = [workout(id, "2026-10-01")]
      await storage.writeSnapshot(await serialize(s), snapshotStats(s))
      if (now - start < 2 * 86_400_000) continue
      const daily = (await workoutId(await storage.readSlot("daily")))!
      const age = now - savedAt.get(daily)!
      expect(age).toBeGreaterThanOrEqual(86_400_000)
      expect(age).toBeLessThan(3 * 86_400_000)
    }
  })

  it("replaces a daily copy dated in the future by a wrong clock", async () => {
    const storage = new RecoveryStorage("clock", memoryStorage())
    const save = async (id: number, at: string) => {
      vi.setSystemTime(new Date(at))
      await storage.writeSnapshot(await serialize(snap(id)), snapshotStats(snap(id)))
    }
    await save(1, "2027-10-01T12:00:00Z")
    await save(2, "2027-10-01T13:00:00Z")
    await save(3, "2026-10-01T12:00:00Z")
    await save(4, "2026-10-01T13:00:00Z")
    await save(5, "2026-10-03T12:00:00Z")
    await save(6, "2026-10-03T13:00:00Z")
    expect([3, 4]).toContain(await workoutId(await storage.readSlot("daily")))
  })

  it("swaps the undo copy with the live data, and the next restore saves the user's own data", async () => {
    const storage = new RecoveryStorage("undo-swap", memoryStorage())
    active.storage = storage
    setStorageFactory(() => storage)
    configure("undo-swap")
    await storage.writeSnapshot(await serialize(snap(1)), snapshotStats(snap(1)))
    await storage.writeSnapshot(await serialize(snap(2)), snapshotStats(snap(2)))
    markHydrated(snap(9))
    const live = () => getState().snapshot.workouts[0].id
    const undo = async () => workoutId(await storage.readSlot("undo"))

    await restoreFromSlot("daily")
    expect([live(), await undo()]).toEqual([1, 9])
    await restoreFromSlot("undo")
    expect([live(), await undo()]).toEqual([9, 1])
    await restoreFromSlot("daily")
    expect([live(), await undo()]).toEqual([1, 9])
    // Restores in a row keep the data from before the first one.
    await restoreFromSlot("daily")
    expect([live(), await undo()]).toEqual([1, 9])
  })

  it("keeps the undo copy when restoring it fails", async () => {
    const base = memoryStorage()
    const storage = new RecoveryStorage("undo-fails", base)
    active.storage = storage
    setStorageFactory(() => storage)
    configure("undo-fails")
    await storage.saveUndo(await serialize(snap(1)), snapshotStats(snap(1)))
    markHydrated(snap(2))
    vi.spyOn(base, "writeSnapshot").mockRejectedValueOnce(new Error("disk full"))
    await expect(restoreFromSlot("undo")).rejects.toThrow("disk full")
    expect(await workoutId(await storage.readSlot("undo"))).toBe(1)
    expect(getState().snapshot.workouts[0].id).toBe(2)
  })

  it("refuses a copy that a save moved after the user picked it", async () => {
    const storage = new RecoveryStorage("moved", memoryStorage())
    active.storage = storage
    setStorageFactory(() => storage)
    configure("moved")
    markHydrated(snap(3))
    await storage.writeSnapshot(await serialize(snap(1)), snapshotStats(snap(1)))
    await storage.writeSnapshot(await serialize(snap(2)), snapshotStats(snap(2)))
    const seen = (await storage.list()).previous!.savedAt
    vi.setSystemTime(new Date("2026-10-14T12:01:00Z"))
    await storage.writeSnapshot(await serialize(snap(3)), snapshotStats(snap(3)))
    await storage.writeSnapshot(await serialize(snap(4)), snapshotStats(snap(4)))
    await expect(restoreFromSlot("previous", seen)).rejects.toThrow("just changed")
    expect(getState().snapshot.workouts[0].id).toBe(3)
  })

  it("keeps the user's newest data live or in the undo slot, in any order of restores, undos and edits", async () => {
    // Every sequence of five steps: edit, restore previous, restore daily, undo.
    const steps = ["edit", "previous", "daily", "undo"] as const
    for (let sequence = 0; sequence < steps.length ** 5; sequence++) {
      // fake-indexeddb slows down with every transaction it has ever run.
      globalThis.indexedDB = new IDBFactory()
      const storage = new RecoveryStorage(`order-${sequence}`, memoryStorage())
      active.storage = storage
      setStorageFactory(() => storage)
      configure(`order-${sequence}`)
      for (const id of [1, 2, 3]) await storage.writeSnapshot(await serialize(snap(id)), snapshotStats(snap(id)))
      let mine = 10
      markHydrated(snap(mine))
      const taken: string[] = []
      for (let i = 0; i < 5; i++) {
        const step = steps[Math.floor(sequence / steps.length ** i) % steps.length]
        taken.push(step)
        if (step === "edit") { markHydrated(snap(++mine)); continue }
        if (!(await storage.readSlot(step))) continue
        await restoreFromSlot(step)
        // Going back to their own older data makes that the one to keep.
        const live = getState().snapshot.workouts[0].id
        if (step === "undo" && live >= 10) mine = live
        const held = [live, await workoutId(await storage.readSlot("undo"))]
        expect(held, taken.join(", ")).toContain(mine)
      }
    }
  }, 60_000)
})
