// expo-file-system v19 split the API: the free-function helpers we use
// (documentDirectory, getInfoAsync, moveAsync) live under "expo-file-system/legacy". The new class-based `File`/`Directory`
// API isn't worth migrating to right now — it's the same persistence model.
import * as FileSystem from "expo-file-system/legacy"

const ROOT = FileSystem.documentDirectory + "lift/"

/** The account's folder, where the engine keeps engine.sqlite next to any
 *  snapshot files an older build left. */
export function accountDirUri(subPath: string): string {
  return dirFor(subPath)
}

function dirFor(subPath: string) {
  // subPath may contain "/" — translate to a single safe segment.
  const safe = subPath.replace(/[^a-zA-Z0-9_-]/g, "_")
  return ROOT + safe + "/"
}

/**
 * Moves a store kept under `fromSubPath` to `toSubPath`: the whole folder, so
 * the snapshot, its restore points and the crash log go together in one
 * rename. Only when the new folder does not exist yet and the old one does, so
 * it runs once per account and never overwrites a store. Returns whether it
 * moved anything. Throws if the move fails: the caller must not go on to load
 * an empty store while the data sits in the old folder.
 */
export async function adoptLegacyStore(
  fromSubPath: string,
  toSubPath: string
): Promise<boolean> {
  const from = dirFor(fromSubPath).replace(/\/$/, "")
  const to = dirFor(toSubPath).replace(/\/$/, "")
  if (from === to) return false
  if ((await FileSystem.getInfoAsync(to)).exists) return false
  if (!(await FileSystem.getInfoAsync(from)).exists) return false
  await FileSystem.moveAsync({ from, to })
  return true
}
