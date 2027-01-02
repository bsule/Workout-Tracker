import type { BlobStorage } from "@lift/core/store/storage"
import { adoptLegacyIdbStore, IdbStorage } from "./idb"
import { adoptLegacyOpfsStore, isOpfsAvailable, moveIdbStoreToOpfs, OpfsStorage } from "./opfs"
import { RecoveryStorage } from "./recovery"

let activeStorage: RecoveryStorage | null = null
export function getActiveWebStorage() { return activeStorage }

// OPFS where supported, IDB fallback. Both adapters re-resolve their handles
// per operation and serialize writes, so neither suffers from stale-handle
// or read-modify-write race classes of bugs. Called only from StoreProvider's
// load effect, so always in a browser.
export function pickWebStorage(subPath: string): BlobStorage {
  activeStorage = new RecoveryStorage(subPath,
    isOpfsAvailable() ? new OpfsStorage(subPath) : new IdbStorage(subPath))
  return activeStorage
}

/**
 * Brings a store kept in an older place to where pickWebStorage() looks for
 * `toSubPath`, when there is none there yet: one kept under `fromSubPath`, or
 * one saved in IndexedDB before this browser could write to OPFS. Runs before
 * configure(), once per account: the old copy is gone afterwards. Returns
 * whether it moved anything.
 */
export async function adoptLegacyWebStore(
  fromSubPath: string,
  toSubPath: string
): Promise<boolean> {
  if (fromSubPath === toSubPath) return false
  if (!isOpfsAvailable()) return adoptLegacyIdbStore(fromSubPath, toSubPath)
  // The account's own copy first: it is newer than one still under the username.
  if (await moveIdbStoreToOpfs(toSubPath, toSubPath)) return true
  if (await adoptLegacyOpfsStore(fromSubPath, toSubPath)) return true
  return moveIdbStoreToOpfs(fromSubPath, toSubPath)
}
