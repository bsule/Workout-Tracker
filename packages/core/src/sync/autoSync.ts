/**
 * Manual sync orchestration. The app is local-first by default; the user
 * triggers a round-trip from a Settings button. Server enforces a daily
 * push budget (5/day at the time of writing).
 *
 * Flow on click:
 *   0. Nothing changed since the last upload and the cloud still holds it
 *      (HEAD): done, no upload and no budget spent. See unchangedSince().
 *   1. Push the in-memory snapshot. ETag/If-Match from the transport.
 *   2. On 200 → done.
 *   3. On 412 (stale) → return { kind: "stale" } so the UI can ask the
 *      user whether to pull cloud (pullAndReplace) or overwrite cloud
 *      (forcePush).
 *   4. On 429 (over quota) → throw SyncQuotaExceededError so UI can show
 *      "X uses today, resets at Y".
 *
 * Pulls (and quota fetches) are unrestricted, so reading remaining quota
 * for the UI is free.
 *
 * Every path here that leaves local and cloud in agreement calls
 * markSynced() (see syncClock.ts). That single clock drives the "last synced"
 * label and the daily check in maybeAutoSync(), so a manual "Sync now"
 * resets the auto-sync timer with no extra wiring.
 */

import { parse, serialize } from "../store/blob"
import type { Snapshot } from "../store/schema"
import { captureStoreSession, replaceSnapshotFromBytes } from "../store/persist"
import { getState } from "../store/store"
import {
  getSyncClock,
  hasCloudConflict,
  loadSyncClock,
  markCloudNewer,
  markSynced,
  type UploadMarker,
} from "./syncClock"
import {
  _internalPullBytes,
  captureSyncSession,
  getTransport,
  isSyncConfigured,
  pushNow,
} from "./index"
import {
  CloudflareTransport,
  StaleSnapshotError,
  SyncQuotaExceededError,
  type Quota,
} from "./cloudflareTransport"

function operation() {
  const sync = captureSyncSession()
  const account = captureStoreSession()
  return { transport: sync.transport, check() { sync.check(); account() } }
}

/** Row counts first, so a changed account is usually told apart without
 * encoding it. */
function sizeOf(s: Snapshot): string {
  return `${s.sets.length}.${s.workouts.length}.`
}

/** Null where Web Crypto is missing (an insecure origin): always upload then. */
async function digestOf(s: Snapshot, bytes: Uint8Array): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null
  // From byte 10: the gzip header carries the time of encoding.
  const hash = await crypto.subtle.digest("SHA-256", bytes.slice(10))
  return sizeOf(s) + Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("")
}

/** The snapshot objects known to encode to a marker, this session. Only ever
 * used to say "changed" early, which spares encoding twice. */
const encodedAs = new WeakMap<Snapshot, string>()
let lastStamp: string | null = null

function remember(s: Snapshot, stamp: string) {
  encodedAs.set(s, stamp)
  lastStamp = stamp
}

async function markPushed(s: Snapshot, pushed: { etag: string; stamp: string; bytes: Uint8Array }, check: () => void) {
  // A failed fingerprint costs only the next skip, never this sync.
  const digest = await digestOf(s, pushed.bytes).catch(() => null)
  check()
  if (digest) remember(s, pushed.stamp)
  markSynced(Date.now(), digest ? { etag: pushed.etag, stamp: pushed.stamp, digest } : null)
}

/**
 * True only when the data encodes to the bytes last uploaded and the cloud
 * still holds them. Anything unknown is false, which uploads as before.
 */
async function unchangedSince(marker: UploadMarker, session: ReturnType<typeof operation>): Promise<boolean> {
  const t = session.transport
  const { snapshot, hydrated } = getState()
  if (!(t instanceof CloudflareTransport) || !hydrated) return false
  if (t.getEtag() !== marker.etag || !marker.digest.startsWith(sizeOf(snapshot))) return false
  if (marker.stamp === lastStamp && encodedAs.get(snapshot) !== marker.stamp) return false
  if ((await digestOf(snapshot, await serialize(snapshot, marker.stamp))) !== marker.digest) return false
  session.check()
  remember(snapshot, marker.stamp)
  if ((await t.headSnapshot()) !== marker.etag) return false
  session.check()
  // An edit made meanwhile is not in the cloud.
  return getState().snapshot === snapshot && t.getEtag() === marker.etag
}

export type SyncOutcome =
  | { kind: "pushed"; quota: Quota | null }
  | { kind: "stale"; remoteEtag: string | null }

export interface RemotePreview {
  exportedAt: string | null
  workoutCount: number
  setCount: number
  customExerciseCount: number
  gymCount: number
  bytes: Uint8Array
}

/**
 * Run a full sync. Push first; on stale, return { kind: "stale" } so the
 * caller can prompt the user (pull cloud vs. overwrite cloud). Throws
 * SyncQuotaExceededError if the user is over their daily budget. Throws
 * any other transport error too — caller should surface to the UI.
 */
export async function syncNow(): Promise<SyncOutcome> {
  if (!isSyncConfigured()) {
    throw new Error("sync transport not configured (not signed in?)")
  }
  const session = operation()
  try {
    const { uploaded } = await loadSyncClock()
    session.check()
    if (uploaded && (await unchangedSince(uploaded, session))) {
      markSynced(Date.now(), uploaded)
      return { kind: "pushed", quota: null }
    }
    session.check()
    const snapshot = getState().snapshot
    const pushed = await pushNow(snapshot)
    session.check()
    await markPushed(snapshot, pushed, session.check)
    return { kind: "pushed", quota: null }
  } catch (e) {
    session.check()
    if (e instanceof StaleSnapshotError) {
      // Nothing was overwritten: the server refused the push on its If-Match
      // precondition. Record which cloud version won so the host can tell the
      // user once — the manual button and the automatic check share this.
      markCloudNewer(e.remoteEtag)
      return { kind: "stale", remoteEtag: e.remoteEtag }
    }
    if (e instanceof SyncQuotaExceededError) throw e
    throw e
  }
}

/**
 * Push local snapshot, overwriting whatever is in the cloud. Reads the
 * cloud's etag first (HEAD, or a pull when HEAD does not answer) so the
 * server accepts the push, then pushes. Use
 * after syncNow() returns { kind: "stale" } and the user chooses to
 * overwrite cloud.
 */
export async function forcePush(): Promise<void> {
  if (!isSyncConfigured()) {
    throw new Error("sync transport not configured (not signed in?)")
  }
  const session = operation()
  // Adopting the cloud etag before the push is the point here: the user chose
  // to overwrite the cloud copy, and the push needs its etag to be accepted.
  const t = session.transport
  const remote = t instanceof CloudflareTransport ? await t.headSnapshot() : undefined
  session.check()
  if (remote !== undefined && t instanceof CloudflareTransport) t.setEtag(remote)
  else await _internalPullBytes()
  session.check()
  const snapshot = getState().snapshot
  const pushed = await pushNow(snapshot)
  session.check()
  await markPushed(snapshot, pushed, session.check)
}

/**
 * Pull and replace local snapshot. Downloads do not consume the push budget.
 * Returns true if a remote snapshot existed and was applied.
 */
export async function pullAndReplace(): Promise<boolean> {
  if (!isSyncConfigured()) return false
  const session = operation()
  const t = session.transport
  // Download without adopting the cloud etag. If the replace below fails (a
  // newer app's copy, a full disk), the device must keep its old etag, or the
  // next Sync now would push stale local data over the newer cloud copy.
  const result = t instanceof CloudflareTransport
    ? await t.previewSnapshot()
    : await _internalPullBytes()
  session.check()
  if (!result) {
    // The cloud is empty: nothing is replaced, and the next push is a first one.
    if (t instanceof CloudflareTransport) t.setEtag(null)
    return false
  }
  await replaceSnapshotFromBytes(result.bytes)
  session.check()
  if (t instanceof CloudflareTransport) t.setEtag(result.etag)
  markSynced()
  return true
}

/**
 * Pull the remote snapshot and parse it for preview metadata. Returns null
 * if the user has never pushed. The raw bytes are returned alongside the
 * counts so applyRemoteBytes() can replace local without a second fetch.
 */
export async function previewRemote(): Promise<RemotePreview | null> {
  if (!isSyncConfigured()) {
    throw new Error("sync transport not configured (not signed in?)")
  }
  const session = operation()
  const t = session.transport
  // Preview does not mutate the transport, even while a push is in flight.
  const result = await (t instanceof CloudflareTransport ? t.previewSnapshot() : t.pullSnapshot())
  session.check()
  if (!result) return null
  const { snapshot } = await parse(result.bytes)
  session.check()
  previews.set(result.bytes, { etag: result.etag, session })
  return {
    exportedAt: snapshot.exported_at ?? null,
    workoutCount: snapshot.workouts.length,
    setCount: snapshot.sets.length,
    customExerciseCount: snapshot.exercises.filter((e) => e.is_custom).length,
    gymCount: snapshot.gyms.length,
    bytes: result.bytes,
  }
}

/** The etag each previewRemote() result came with, so taking that copy
 *  adopts its version. Weak: a preview nobody applies costs nothing. */
const previews = new WeakMap<Uint8Array, { etag: string; session: ReturnType<typeof operation> }>()

/** Replace local snapshot with bytes already pulled (typically from previewRemote). */
export async function applyRemoteBytes(bytes: Uint8Array): Promise<void> {
  const preview = previews.get(bytes)
  if (!preview) throw new Error("Preview the cloud snapshot again before restoring it.")
  preview.session.check()
  await replaceSnapshotFromBytes(bytes)
  preview.session.check()
  // Local now is that cloud version, so the next push may go on top of it.
  const t = preview.session.transport
  if (t instanceof CloudflareTransport) t.setEtag(preview.etag)
  markSynced()
}

/** Fetch current daily push quota from the server. Bypasses the budget. */
export async function fetchQuota(): Promise<Quota | null> {
  const t = getTransport()
  if (!(t instanceof CloudflareTransport)) return null
  return t.getQuota()
}

/** Auto-sync fires when the clock is this old (20 hours: daily cadence with leeway for workout time variation). */
export const AUTO_SYNC_PERIOD_MS = 20 * 60 * 60 * 1000
/** After a failed attempt, stay off the network for this long before retrying on app open. */
export const AUTO_SYNC_RETRY_MS = 15 * 60 * 1000

let autoInFlight = false
let lastAutoAttemptAt = 0

export type AutoSyncSkip =
  | "in-flight"
  | "not-configured"
  | "not-hydrated"
  | "empty"
  | "not-due"
  | "cooling-down"
  | "cloud-newer"

export type AutoSyncResult =
  | { kind: "skipped"; reason: AutoSyncSkip }
  | { kind: "synced" }
  | { kind: "stale" }
  | { kind: "failed"; error: unknown }

/**
 * Push if this device hasn't synced in a day. Hosts call this on app open
 * (web: after hydrate; mobile: after bootstrap and on AppState "active").
 *
 * Cheap to call often. After the first call of a session the clock is in
 * memory, so the common "not due" answer costs one subtraction — no disk, no
 * network, no render. Offline is not a special case: the push rejects, the
 * clock does not move, the sync stays due, and the cooldown keeps the app off
 * the network for 15 minutes. Nothing is shown to the user either way.
 *
 * Never throws.
 */
export async function maybeAutoSync(
  now: number = Date.now()
): Promise<AutoSyncResult> {
  if (autoInFlight) return skipped("in-flight")
  if (!isSyncConfigured()) return skipped("not-configured")

  const state = getState()
  // Pushing before hydrate would upload the empty starting snapshot and
  // overwrite the cloud copy with nothing.
  if (!state.hydrated) return skipped("not-hydrated")
  // Same risk after a wipe or a fresh install that restored nothing. A manual
  // push is the user's decision; an automatic one must not silently erase the
  // cloud copy.
  if (state.snapshot.workouts.length === 0) return skipped("empty")

  const session = operation()
  await loadSyncClock()
  try { session.check() } catch { return skipped("not-configured") }
  const clock = getSyncClock()
  // A refused push stays refused until the user chooses pull or overwrite.
  // Retrying can only fail again, so stay off the network entirely.
  if (hasCloudConflict()) return skipped("cloud-newer")
  if (clock.lastSyncedAt !== null && now - clock.lastSyncedAt < AUTO_SYNC_PERIOD_MS) {
    return skipped("not-due")
  }
  if (lastAutoAttemptAt > 0 && now - lastAutoAttemptAt < AUTO_SYNC_RETRY_MS) {
    return skipped("cooling-down")
  }

  autoInFlight = true
  lastAutoAttemptAt = now
  try {
    // syncNow() calls markSynced() itself on a 200.
    const outcome = await syncNow()
    if (outcome.kind === "pushed") return { kind: "synced" }
    // syncNow() recorded the conflict. Resolving it means choosing between two
    // datasets, so the host asks the user — see shouldPromptCloudNewer().
    return { kind: "stale" }
  } catch (error) {
    // Offline, over quota, or a server error.
    return { kind: "failed", error }
  } finally {
    autoInFlight = false
  }
}

function skipped(reason: AutoSyncSkip): AutoSyncResult {
  return { kind: "skipped", reason }
}

/** Test seam: forget what a page load forgets. */
export function _resetAutoSyncState(): void {
  autoInFlight = false
  lastAutoAttemptAt = 0
  lastStamp = null
}
