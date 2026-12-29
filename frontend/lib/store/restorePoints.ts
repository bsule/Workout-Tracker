import { getState } from "@lift/core/store/store"
import { parse, serialize } from "@lift/core/store/blob"
import { replaceSnapshotFromBytes, snapshotStats } from "@lift/core/store/persist"
import { recomputeAllPrs } from "@lift/core/store/mutations"
import { getActiveWebStorage } from "./storage"
import type { RestoreSlot } from "./storage/recovery"

let lastRestored: object | null = null

function active() {
  const storage = getActiveWebStorage()
  if (!storage || !getState().hydrated) throw new Error("No local store is open.")
  return storage
}

export async function saveRecoveryCopy() {
  const storage = active()
  const snapshot = getState().snapshot
  const bytes = await serialize(snapshot)
  if (active() !== storage) throw new Error("The account changed. Please try again.")
  await storage.saveUndo(bytes, snapshotStats(snapshot))
}

export async function listRestorePoints() { return active().list() }

/** Restores the copy in `slot`. `savedAt` is the one the user agreed to: a save
 * moves the copies along, so the slot may hold another one by now. */
export async function restoreFromSlot(slot: RestoreSlot, savedAt?: string) {
  const storage = active()
  const point = await storage.readPoint(slot)
  if (!point) throw new Error("That restore point no longer exists.")
  if (savedAt !== undefined && point.stats.savedAt !== savedAt) {
    throw new Error("The restore points just changed. Check the list and try again.")
  }
  const { migrated } = await parse(point.bytes)
  if (active() !== storage) throw new Error("The account changed. Please try again.")
  // The undo slot must never swap the user's own data for a copy. So a restore
  // right after another one keeps the slot: the data it replaces came from a
  // copy. An undo swaps the live data and the slot, and which of the two is a
  // copy swaps with them. Same rule as mobile (crates/lift-native/src/storage.rs).
  const liveIsCopy = getState().snapshot === lastRestored
  const ownData = slot === "undo" && !storage.undoIsCopy
  const undoMode = ownData ? "swap" : slot !== "undo" && liveIsCopy && !storage.undoIsCopy ? "keep" : "save"
  await storage.restoring(() => replaceSnapshotFromBytes(point.bytes), undoMode, liveIsCopy)
  if (active() !== storage) throw new Error("The account changed. Please try again.")
  if (migrated) recomputeAllPrs()
  lastRestored = ownData ? null : getState().snapshot
}
