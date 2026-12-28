import "fake-indexeddb/auto"
import { gzipSync } from "fflate"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { RecoveryStorage } from "../frontend/lib/store/storage/recovery"
import {
  configure, flushNow, flushOnHide, hydrate, replaceSnapshotFromBytes, runBatched, setStorageFactory,
} from "@lift/core/store/persist"
import { parse, serialize } from "@lift/core/store/blob"
import { createExercise } from "@lift/core/store/mutations"
import { getState } from "@lift/core/store/store"
import type { Snapshot } from "@lift/core/store/schema"
import { blankSnapshot, workout } from "./helpers/build"
import { memoryStorage } from "./helpers/store"

function disk() {
  const base = memoryStorage()
  const write = vi.spyOn(base, "writeSnapshot")
  return { base, write }
}
function snap() {
  const s = blankSnapshot()
  s.workouts = [workout(1, "2026-10-01")]
  return s
}
async function onDisk(base: { lastWritten: Uint8Array | null }) {
  return (await parse(base.lastWritten!)).snapshot
}
const names = (s: Snapshot) => s.exercises.map((e) => e.name)
const add = (name: string) => createExercise({ name, category: "chest" })

let n = 0
/** A fresh account whose current copy is `seed`, loaded the way the web does. */
async function load(seed: Snapshot | null = snap()) {
  const d = disk()
  if (seed) await d.base.writeSnapshot(await serialize(seed))
  d.write.mockClear()
  const path = `skip-${n++}`
  const storage = new RecoveryStorage(path, d.base)
  setStorageFactory(() => storage)
  configure(path)
  await hydrate()
  return { ...d, storage, path }
}
/** flushOnHide returns nothing; joining the save it started waits for it. */
async function hide() {
  flushOnHide()
  await flushNow()
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  vi.spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => {
  // A new path drops retry and debounce timers of the previous store.
  setStorageFactory(() => memoryStorage())
  configure(`idle-${n++}`)
  vi.restoreAllMocks()
})

describe("saves with nothing new", () => {
  it("writes nothing on hide after a clean load and keeps the restore points", async () => {
    const { write, storage } = await load()
    await hide()
    await hide()
    expect(write).not.toHaveBeenCalled()
    expect(await storage.list()).toEqual({})
  })

  it("saves an edit once, and later hides keep the way back to before it", async () => {
    const { base, write, storage } = await load()
    add("Edit")
    await hide()
    await hide()
    await hide()
    expect(write).toHaveBeenCalledTimes(1)
    expect(names(await onDisk(base))).toEqual(["Edit"])
    expect(names((await parse((await storage.readSlot("previous"))!)).snapshot)).toEqual([])
  })

  it("writes on hide after a failed save", async () => {
    const { base, write } = await load()
    add("Edit")
    write.mockRejectedValueOnce(new Error("disk full"))
    await expect(flushNow()).rejects.toThrow("disk full")
    await hide()
    expect(write).toHaveBeenCalledTimes(2)
    expect(names(await onDisk(base))).toEqual(["Edit"])
  })

  it("saves again when the log could not be cleared", async () => {
    const { base, write } = await load()
    add("Edit")
    vi.spyOn(base, "clearPending").mockRejectedValueOnce(new Error("locked"))
    await expect(flushNow()).rejects.toThrow("locked")
    await hide()
    expect(write).toHaveBeenCalledTimes(2)
    expect(await base.readPending()).toEqual([])
  })

  it("saves edits that skipped the crash log", async () => {
    const { base, write } = await load()
    await runBatched(() => { add("Bulk") })
    await hide()
    expect(write).toHaveBeenCalledTimes(1)
    expect(names(await onDisk(base))).toEqual(["Bulk"])
  })

  it("includes an edit made while a save is writing, with a hide in the middle", async () => {
    const { base, write } = await load()
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    let started!: () => void
    const writing = new Promise<void>((resolve) => { started = resolve })
    const written: Uint8Array[] = []
    write.mockImplementation(async (bytes) => {
      written.push(bytes)
      started()
      await gate
    })
    add("First")
    const saving = flushNow()
    await writing
    add("Second")
    flushOnHide()
    release()
    await saving
    expect(names((await parse(written.at(-1)!)).snapshot)).toEqual(["First", "Second"])
    expect(await base.readPending()).toEqual([])
    write.mockClear()
    await hide()
    expect(write).not.toHaveBeenCalled()
  })

  it("replays the log of a killed tab, clears it, then has nothing to save", async () => {
    const d = disk()
    await d.base.writeSnapshot(await serialize(snap()))
    const row = { id: 100001, name: "Killed", category: "chest", kind: "weight_reps", is_custom: true }
    await d.base.appendPending(JSON.stringify({ op: "create_exercise", row }))
    d.write.mockClear()
    setStorageFactory(() => d.base)
    configure(`skip-${n++}`)
    await hydrate()
    await hide()
    expect(d.write).toHaveBeenCalledTimes(1)
    expect(names(await onDisk(d.base))).toEqual(["Killed"])
    expect(await d.base.readPending()).toEqual([])
  })

  it("creates the first file, and retries on hide if that failed", async () => {
    const d = disk()
    d.write.mockRejectedValueOnce(new Error("disk full"))
    setStorageFactory(() => d.base)
    configure(`skip-${n++}`)
    await hydrate()
    expect(d.base.lastWritten).toBeNull()
    await hide()
    expect(d.base.lastWritten).not.toBeNull()
    await hide()
    expect(d.write).toHaveBeenCalledTimes(2)
  })

  it("saves a fallback copy adopted because the current file is missing", async () => {
    const d = disk()
    const bytes = await serialize(snap())
    setStorageFactory(() => ({ ...d.base, snapshotCandidates: () => [async () => null, async () => bytes] }))
    configure(`skip-${n++}`)
    await hydrate()
    await hide()
    expect(d.write).toHaveBeenCalledTimes(1)
  })

  it("saves a repaired snapshot when the save at load failed", async () => {
    const d = disk()
    const seed = snap()
    seed.gyms = [{ id: 1, name: "A" }, { id: 2, name: "A" }]
    await d.base.writeSnapshot(await serialize(seed))
    d.write.mockClear()
    d.write.mockRejectedValueOnce(new Error("disk full"))
    setStorageFactory(() => d.base)
    configure(`skip-${n++}`)
    await hydrate()
    await hide()
    expect((await onDisk(d.base)).gyms).toHaveLength(1)
  })

  it("has nothing to save after a replace, but rewrites one it had to repair", async () => {
    const { write } = await load()
    await replaceSnapshotFromBytes(await serialize(snap()))
    await hide()
    expect(write).toHaveBeenCalledTimes(1)
    const seed = snap()
    seed.gyms = [{ id: 1, name: "A" }, { id: 2, name: "A" }]
    await replaceSnapshotFromBytes(await serialize(seed))
    await hide()
    expect(write).toHaveBeenCalledTimes(3)
  })

  it("saves a replace that migrated an older copy", async () => {
    const { base, write } = await load()
    const old = { ...snap(), schema_version: 8 }
    await replaceSnapshotFromBytes(gzipSync(new TextEncoder().encode(JSON.stringify(old))))
    await hide()
    expect(write).toHaveBeenCalledTimes(2)
    expect((await onDisk(base)).schema_version).toBeGreaterThan(8)
    expect(await base.readPending()).toEqual([])
  })

  it("clears a log line added during a replace", async () => {
    const { base, write } = await load()
    const bytes = await serialize(snap())
    write.mockImplementationOnce(async () => { add("Dropped") })
    await replaceSnapshotFromBytes(bytes)
    expect(await base.readPending()).toHaveLength(1)
    await hide()
    expect(await base.readPending()).toEqual([])
  })

  it("writes the data back after site storage is cleared", async () => {
    const { base, write } = await load()
    add("Kept")
    await hide()
    vi.spyOn(base, "hasSnapshot").mockResolvedValueOnce(false)
    await hide()
    expect(write).toHaveBeenCalledTimes(2)
    expect(names(await onDisk(base))).toEqual(["Kept"])
  })

  it("saves when the existence check fails", async () => {
    const { base, write } = await load()
    vi.spyOn(base, "hasSnapshot").mockRejectedValueOnce(new Error("unreadable"))
    await hide()
    expect(write).toHaveBeenCalledTimes(1)
  })

  it("saves an edit made during the existence check", async () => {
    const { base, write } = await load()
    let answer!: (there: boolean) => void
    vi.spyOn(base, "hasSnapshot").mockReturnValueOnce(new Promise((resolve) => { answer = resolve }))
    const saving = flushNow()
    await Promise.resolve()
    add("Meanwhile")
    answer(true)
    await saving
    expect(write).toHaveBeenCalledTimes(1)
    expect(names(await onDisk(base))).toEqual(["Meanwhile"])
  })

  it("decides per account after a switch", async () => {
    const a = disk()
    const b = disk()
    await a.base.writeSnapshot(await serialize(snap()))
    a.write.mockClear()
    const paths = [`skip-${n++}`, `skip-${n++}`]
    setStorageFactory((path) => (path === paths[0] ? a.base : b.base))
    configure(paths[0])
    await hydrate()
    configure(paths[1])
    await hydrate()
    expect(b.write).toHaveBeenCalledTimes(1) // no file yet
    configure(paths[0])
    await hydrate()
    await hide()
    expect(a.write).not.toHaveBeenCalled()
    add("A only")
    await hide()
    expect(a.write).toHaveBeenCalledTimes(1)
    expect(b.write).toHaveBeenCalledTimes(1)
    expect(names(getState().snapshot)).toEqual(["A only"])
  })
})
