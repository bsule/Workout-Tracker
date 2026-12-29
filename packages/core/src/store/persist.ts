import { parse, serialize, SnapshotTooNewError } from "./blob"
import { newDeviceId } from "./ids"
import { recomputePrsForExercises } from "./prs"
import { emptySnapshot, type Snapshot } from "./schema"
import type { BlobStorage, SnapshotStats } from "./storage/types"
import { clearDirty, getState, markHydrated, markUnhydrated } from "./store"
import { dedupeGyms } from "./repair"
import { renameGymIn } from "./gymRules"

// Storage adapter is injected by the host app (web: IDB/OPFS, mobile: FS).
type StorageFactory = (subPath: string) => BlobStorage
let storageFactory: StorageFactory | null = null
export function setStorageFactory(f: StorageFactory) {
  storageFactory = f
}

let storage: BlobStorage | null = null
let storageKey: string | null = null
let storageSession = 0
/** Capture before asynchronous work, including network requests. A reopened
 * account gets a new session even when its path or adapter is reused. */
export function captureStoreSession(): () => void {
  const session = storageSession
  return () => {
    if (session !== storageSession || !getState().hydrated) {
      throw new Error("The account changed during the operation.")
    }
  }
}
let hydratePromise: Promise<void> | null = null
let flushTimer: ReturnType<typeof setTimeout> | null = null
let pendingRecordingPaused = 0 // refcount; >0 disables crash log appends.
let consecutiveFlushFailures = 0
let flushInFlight: Promise<void> | null = null
// The snapshot object known to be on disk for `storage`, so a flush with
// nothing new (every tab hide) can skip the encode and write. Null whenever
// that is not certain: during a write, and after one failed. `appends` catches
// a log line added since the log was last cleared, which the next save must
// still clear even when the snapshot is unchanged.
let onDisk: { storage: BlobStorage; snapshot: Snapshot; appends: number } | null = null
let pendingAppends = 0
// A replace (cloud pull, restore) swaps the snapshot out from under the flush
// path. A flush must not write the outgoing snapshot after the new one lands:
// one that starts during the replace skips (the replace writes anyway), and
// one that serialized before it began sees the generation move and skips.
let replaceGeneration = 0
let replaceInFlight = 0
// Set by unload(), cleared by configure(). A detached tab must write nothing
// more: after a failed final save the editor lock is released anyway, and a
// retry from this tab would land on top of the next owner's data.
let detached = false

// 30s: per-mutation appends already crash-log every write immediately, and
// `flushOnHide` requests a save on app suspend, so the only thing the
// debounced flush adds is consolidating the crash log into a fresh snapshot
// for faster next-boot hydrate. Doing that frequently (5s) caused the heavy
// main-thread JSON.stringify + gzipSync to land mid-workout. Web now encodes
// in a worker; the debounce still avoids needless disk/recovery-copy rotation.
const FLUSH_DEBOUNCE_MS = 30000
// Exponential backoff for retrying failed flushes — 1s, 2s, 4s, 8s, 16s,
// then capped. Each successful flush resets the counter.
const FLUSH_RETRY_BASE_MS = 1000
const FLUSH_RETRY_MAX_MS = 16000

export function configure(subPath: string) {
  if (storageKey === subPath) return
  if (!storageFactory) {
    throw new Error(
      "lift/core: storage factory not set. Call setStorageFactory(...) before configure()."
    )
  }
  // A flush armed by the previous sub-path would write the outgoing user's
  // in-memory snapshot into the incoming user's file. Their ops replay anyway.
  if (flushTimer) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  const switching = storageKey !== null
  detached = false
  storageSession++
  storage = storageFactory(subPath)
  storageKey = subPath
  hydratePromise = null
  onDisk = null
  if (switching) markUnhydrated()
}

/**
 * Saves and forgets the loaded store, for sign-out. Nothing stays in memory
 * for the next user to see or for a flush or auto sync to write, and the
 * next configure() and hydrate() load from disk, even for the same user.
 */
export async function unload(): Promise<void> {
  storageSession++
  if (flushTimer) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  const s = storage
  let failure: unknown = null
  if (getState().hydrated) {
    try {
      await flushNow()
      // The save we joined may have started before the latest edits.
      if (getState().local_dirty_since != null) await flushNow()
    } catch (e) {
      failure = e
    }
  }
  // Detach even when the save failed. The caller releases the editor lock
  // next, so the retry the failed save scheduled must not run. Every edit is
  // still in the crash log (appended per op), and the next owner replays it.
  // Bulk import rows are the exception (runBatched skips the log): an import
  // whose save already failed has reported it, and one still running here has
  // its own save refused (see performFlush), so it reports failure too.
  if (flushTimer) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  detached = true
  storage = null
  storageKey = null
  hydratePromise = null
  onDisk = null
  markUnhydrated()
  // Let crash-log appends already queued in the adapter land before the lock
  // is released. readPending() waits behind queued writes in every adapter.
  if (s) await s.readPending().catch(() => {})
  if (failure) throw failure
}

function ensureStorage(): BlobStorage {
  if (!storage) {
    if (!storageFactory) {
      throw new Error(
        "lift/core: storage factory not set. Call setStorageFactory(...) before hydrate()."
      )
    }
    storage = storageFactory("default")
    storageKey = "default"
  }
  return storage
}

export async function hydrate(): Promise<void> {
  if (hydratePromise) return hydratePromise
  hydratePromise = (async () => {
    const s = ensureStorage()
    const loaders = s.snapshotCandidates?.() ?? [() => s.readSnapshot()]
    let snap: Snapshot | null = null
    let migrated = false
    // Copies that existed but did not load. Pending ops replay onto whichever
    // copy loads, although they were logged against the newest one; an op
    // that names a row the older copy lacks applies as is. The same is true
    // of the adapter's fallback for a missing file.
    const failed: number[] = []
    let foundBytes = false
    let loadedCurrent = false
    for (const [i, load] of loaders.entries()) {
      try {
        const bytes = await load()
        if (!bytes) continue
        foundBytes = true
        const parsed = await parse(bytes)
        snap = parsed.snapshot
        migrated = parsed.migrated
        loadedCurrent = i === 0
        break
      } catch (e) {
        // A newer build's data is not damaged. Loading an older copy instead
        // and saving it would write over the newer data. Stay unloaded.
        if (e instanceof SnapshotTooNewError) throw e
        console.error("Failed to load a snapshot copy, trying the next one", e)
        failed.push(i)
      }
    }
    const fellBack = snap != null && failed.length > 0
    if (!snap) {
      if (foundBytes || failed.length > 0) {
        throw new Error("No snapshot copy could be loaded. Existing data was left unchanged.")
      }
      snap = emptySnapshot(newDeviceId())
    }

    const appends = pendingAppends
    const pending = await s.readPending()
    if (pending.length > 0) {
      snap = applyPendingOps(snap, pending)
    }
    // Data an older build wrote wrong, fixed on load and saved below.
    const repairedSnap = dedupeGyms(snap)
    const repaired = repairedSnap !== snap
    snap = repairedSnap

    // configure() switched users while this was reading: this data belongs
    // to the old store and must not load into the new one.
    if (s !== storage) return

    if (fellBack) await s.discardSnapshotCopies?.(failed)
    if (s !== storage) return

    markHydrated(snap)
    // Loaded as stored from the current copy: there is nothing to save yet.
    const asStored = loadedCurrent && !migrated && !repaired && pending.length === 0
    onDisk = asStored ? { storage: s, snapshot: snap, appends } : null

    if (migrated) {
      // Schema bump may have added flags that need a full recompute pass
      // (e.g. v4 introduced is_position_pr / was_position_pr).
      const { recomputeAllPrs } = await import("./mutations")
      recomputeAllPrs()
    }

    // The data is loaded from here on, so a failed save must not fail the
    // load: the edits are still in the crash log, and the failed flush has
    // already scheduled its retry with backoff.
    const consolidate = async () => {
      try {
        await flushNow()
      } catch (e) {
        console.error("Loaded the store, but could not save it yet; will retry", e)
      }
    }
    if (pending.length > 0 || migrated || fellBack || repaired) {
      // Persist replayed state and clear the log. After a fallback, write the
      // loaded copy back as current at once: until then the damaged file is
      // what the next launch would try first.
      await consolidate()
    } else {
      // Always make sure we have a snapshot on disk for next launch.
      if (!foundBytes) await consolidate()
    }

  })()
  return hydratePromise
}

export function recordPending(op: unknown) {
  if (!storageFactory) return // not configured (e.g. SSR)
  if (detached) return // unloaded: this tab no longer owns any store
  if (pendingRecordingPaused > 0) {
    // Bulk operation in flight — caller is responsible for flushNow() at the
    // end. Skipping the per-op append avoids O(n²) reads for large imports.
    scheduleFlush()
    return
  }
  const s = ensureStorage()
  const line = JSON.stringify(op)
  pendingAppends++
  // Fire-and-forget; ordering preserved because storage adapters serialize.
  s.appendPending(line).catch((e) =>
    console.error("Failed to append pending op", e)
  )
  scheduleFlush()
}

/**
 * Run a function with the per-op crash log disabled. The in-memory snapshot
 * is still updated normally — caller MUST call flushNow() afterwards (or
 * accept that the 30s debounced flush will eventually fire). Useful for bulk
 * imports where appending 10k lines individually is O(n²).
 */
export async function runBatched<T>(fn: () => Promise<T> | T): Promise<T> {
  pendingRecordingPaused++
  try {
    return await fn()
  } finally {
    pendingRecordingPaused--
  }
}

function scheduleFlush(delay = FLUSH_DEBOUNCE_MS) {
  if (flushTimer) clearTimeout(flushTimer)
  flushTimer = setTimeout(() => {
    flushTimer = null
    void flushNow().catch(() => {}) // performFlush schedules the retry
  }, delay)
}

/**
 * Persist the in-memory snapshot to storage. Resilient to transient I/O
 * failures: on error, schedules a retry with exponential backoff so the
 * user's data isn't permanently lost just because (e.g.) IDB threw a
 * QuotaExceededError or a transient transaction abort. Successful flushes
 * reset the failure counter.
 */
export function flushNow(): Promise<void> {
  if (flushInFlight) return flushInFlight
  flushInFlight = performFlush().finally(() => {
    flushInFlight = null
  })
  return flushInFlight
}

/** Memory, crash log and marker all say `s` already holds the loaded store. */
function nothingNew(s: BlobStorage): boolean {
  const { snapshot, hydrated, local_dirty_since } = getState()
  return (
    hydrated && !detached && replaceInFlight === 0 && s === storage &&
    local_dirty_since == null &&
    onDisk?.storage === s &&
    onDisk.snapshot === snapshot &&
    onDisk.appends === pendingAppends
  )
}

async function performFlush(): Promise<void> {
  // Writing the same data again would cost a full encode and make the
  // "previous" restore point a copy of the current one. The file must still be
  // there: site data can be cleared under an open tab. Without an answer, save.
  const current = storage
  if (current && nothingNew(current)) {
    const there = await current.hasSnapshot?.().catch(() => false)
    // Asked again: edits or a replace may have landed during the check.
    if (there && nothingNew(current)) return
  }
  if (replaceInFlight > 0) return
  if (detached) {
    // Edits made after unload (a bulk import still running) are saved nowhere.
    // Say so, so the import reports failure instead of success.
    if (getState().local_dirty_since != null) {
      throw new Error("The store was closed before these changes could be saved.")
    }
    return
  }
  const { snapshot, hydrated } = getState()
  if (!hydrated) return
  const s = ensureStorage()
  const generation = replaceGeneration
  try {
    // Keep draining while edits arrive during I/O. Awaiters (especially bulk
    // imports, which have no crash log) must not resolve at an older save.
    await writeUntilCurrent(s, snapshot, generation)
  } catch (e) {
    consecutiveFlushFailures += 1
    const delay = Math.min(
      FLUSH_RETRY_BASE_MS * 2 ** (consecutiveFlushFailures - 1),
      FLUSH_RETRY_MAX_MS
    )
    console.error(
      `Failed to flush snapshot (attempt ${consecutiveFlushFailures}, retrying in ${delay}ms)`,
      e
    )
    // No retry for a store that was switched away or unloaded meanwhile.
    if (s === storage && !detached) scheduleFlush(delay)
    throw e
  }
}

async function writeUntilCurrent(s: BlobStorage, snapshot: Snapshot, generation: number): Promise<void> {
  while (s === storage && generation === replaceGeneration) {
    const bytes = await serialize(snapshot)
    // Checked right before the write is queued: the storage adapters queue
    // writes in call order, so a replace that started after this point is
    // queued behind this write and wins.
    if (s !== storage || generation !== replaceGeneration) return
    onDisk = null
    await s.writeSnapshot(bytes, snapshotStats(snapshot))
    // Edits made while the disk write awaited are absent from these bytes.
    // Keep their log (and dirty state) until a later save includes them.
    // A restore or account switch likewise owns the new state and its log.
    if (s !== storage || generation !== replaceGeneration) return
    if (getState().snapshot !== snapshot) {
      snapshot = getState().snapshot
      continue
    }
    const appends = pendingAppends
    await s.clearPending()
    if (s !== storage || generation !== replaceGeneration) return
    if (getState().snapshot !== snapshot) {
      snapshot = getState().snapshot
      continue
    }
    onDisk = { storage: s, snapshot, appends }
    clearDirty()
    consecutiveFlushFailures = 0
    return
  }
}

/** Planned sets are not logged work, so they do not count. */
export function snapshotStats(snap: Snapshot): SnapshotStats {
  let sets = 0
  for (const row of snap.sets) if (!row.is_planned) sets++
  return {
    savedAt: new Date().toISOString(),
    workouts: snap.workouts.length,
    sets,
  }
}

/**
 * Replace the in-memory snapshot and on-disk storage with the given bytes
 * (typically pulled from the cloud). Clears the crash log because pending
 * ops are no longer meaningful against the new base. Does NOT invoke flush
 * listeners — this isn't a local change.
 */
export async function replaceSnapshotFromBytes(bytes: Uint8Array): Promise<void> {
  if (detached) throw new Error("The account changed during snapshot replacement.")
  const s = ensureStorage()
  const checkAccount = () => {
    if (s !== storage) throw new Error("The account changed during snapshot replacement.")
  }
  // Before any await: a flush timer firing, or a flush already serializing,
  // would otherwise write the outgoing snapshot over this one.
  replaceGeneration++
  replaceInFlight++
  if (flushTimer) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  try {
    const { snapshot, migrated } = await parse(bytes)
    const { recomputeAllPrs } = await import("./mutations")
    checkAccount()
    if (s.beforeReplace && getState().hydrated) {
      const outgoing = getState().snapshot
      await s.beforeReplace(await serialize(outgoing), snapshotStats(outgoing))
      checkAccount()
    }
    // The log holds edits to the outgoing snapshot. Cleared first, so a kill
    // after the write cannot replay them onto the new one at next boot.
    onDisk = null
    const appends = pendingAppends
    await s.clearPending()
    await s.writeSnapshot(bytes, snapshotStats(snapshot))
    checkAccount()
    // A cloud copy an older build pushed can carry the duplicate gyms too. The
    // bytes on disk stay as pulled; the next load repairs and saves them.
    const loaded = dedupeGyms(snapshot)
    markHydrated(loaded)
    // A migrated or repaired copy differs from the bytes just written.
    if (!migrated && loaded === snapshot) onDisk = { storage: s, snapshot, appends }
    clearDirty()
    consecutiveFlushFailures = 0
    // Same as hydrate(): an older build's PR flags follow older rules, and the
    // next save stamps the current schema, so this is the only chance.
    if (migrated) recomputeAllPrs()
  } finally {
    replaceInFlight--
  }
}

/**
 * Web lifecycle hooks request a save on visibilitychange/pagehide. This is
 * best effort while the page is suspended; ordinary edits also have the crash
 * log. Bulk imports await flushNow explicitly before reporting success.
 */
export function flushOnHide() {
  if (flushTimer) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  void flushNow().catch(() => {})
}

// ---- pending op replay -------------------------------------------

interface OpEnvelope {
  op: string
  [k: string]: unknown
}

/**
 * Exercise ids whose PR flags an op invalidates. Must be read from the
 * snapshot *before* the op is applied, because deletions remove the rows we
 * need to walk (set -> workout_exercise -> exercise).
 */
function prAffectedExercises(snap: Snapshot, op: OpEnvelope): number[] {
  const exerciseOfWe = (weId: number): number[] => {
    const we = snap.workout_exercises.find((x) => x.id === weId)
    return we ? [we.exercise_id] : []
  }
  const exerciseOfSet = (setId: number): number[] => {
    const s = snap.sets.find((x) => x.id === setId)
    return s ? exerciseOfWe(s.workout_exercise_id) : []
  }
  switch (op.op) {
    case "add_set": {
      const row = op.row as Snapshot["sets"][number]
      // Mirrors addSet: a planned set is not a PR candidate, so it can't
      // change anyone's flags. Skipping matters for AI-generated plans,
      // which append one add_set op per planned set.
      if (row.is_planned) return []
      return exerciseOfWe(row.workout_exercise_id)
    }
    case "update_set":
    case "log_planned_set":
    case "delete_set":
      return exerciseOfSet(op.setId as number)
    case "remove_exercise":
      return exerciseOfWe(op.weId as number)
    case "delete_workout":
      return snap.workout_exercises
        .filter((we) => we.workout_id === (op.id as number))
        .map((we) => we.exercise_id)
    default:
      return []
  }
}

export function applyPendingOps(snap: Snapshot, lines: string[]): Snapshot {
  let out = snap
  for (const line of lines) {
    let parsed: OpEnvelope
    try {
      parsed = JSON.parse(line) as OpEnvelope
    } catch {
      continue
    }
    // Read the affected exercises before the op deletes the rows we'd need
    // to walk to find them.
    const affected = prAffectedExercises(out, parsed)
    out = applyOne(out, parsed)
    // Set-level ops carry no PR flags of their own (an `add_set` row is
    // recorded pre-recompute, and `delete_set` is just an id), so replaying
    // them raw leaves is_pr / is_position_pr pointing at the wrong rows —
    // a deleted PR leaves no crown behind, and a new PR never gets one.
    // Recomputing per op matches the live mutation path step for step.
    out = recomputePrsForExercises(out, affected)
  }
  return out
}

function applyOne(snap: Snapshot, op: OpEnvelope): Snapshot {
  switch (op.op) {
    case "update_settings": {
      const patch = op.patch as Partial<Snapshot["settings"]>
      return { ...snap, settings: { ...snap.settings, ...patch } }
    }
    case "create_exercise": {
      const row = op.row as Snapshot["exercises"][number]
      if (snap.exercises.some((e) => e.id === row.id)) return snap
      return { ...snap, exercises: [...snap.exercises, row] }
    }
    case "patch_exercise": {
      const id = op.id as number
      const row = op.row as Snapshot["exercises"][number] | undefined
      if (row && !snap.exercises.some((e) => e.id === id)) {
        return { ...snap, exercises: [...snap.exercises, row] }
      }
      const patch =
        row ?? (op.patch as Partial<Snapshot["exercises"][number]>)
      return {
        ...snap,
        exercises: snap.exercises.map((e) =>
          e.id === id ? { ...e, ...patch } : e
        ),
      }
    }
    case "delete_exercise": {
      const id = op.id as number
      const row = op.row as Snapshot["exercises"][number] | null | undefined
      if (row && !snap.exercises.some((e) => e.id === id)) {
        return { ...snap, exercises: [...snap.exercises, row] }
      }
      return {
        ...snap,
        exercises: snap.exercises.map((e) =>
          e.id === id ? { ...e, is_deleted: true } : e
        ),
      }
    }
    case "create_workout": {
      const row = op.row as Snapshot["workouts"][number]
      if (snap.workouts.some((w) => w.id === row.id)) return snap
      return { ...snap, workouts: [...snap.workouts, row] }
    }
    case "delete_workout": {
      const id = op.id as number
      const wes = snap.workout_exercises.filter((we) => we.workout_id === id)
      const weIds = new Set(wes.map((we) => we.id))
      return {
        ...snap,
        workouts: snap.workouts.filter((w) => w.id !== id),
        workout_exercises: snap.workout_exercises.filter(
          (we) => we.workout_id !== id
        ),
        sets: snap.sets.filter((s) => !weIds.has(s.workout_exercise_id)),
      }
    }
    case "patch_workout": {
      const id = op.id as number
      const patch = op.patch as Partial<Snapshot["workouts"][number]>
      return {
        ...snap,
        workouts: snap.workouts.map((w) =>
          w.id === id ? { ...w, ...patch } : w
        ),
      }
    }
    case "add_exercise": {
      const row = op.row as Snapshot["workout_exercises"][number]
      if (snap.workout_exercises.some((we) => we.id === row.id)) return snap
      return {
        ...snap,
        workout_exercises: [...snap.workout_exercises, row],
      }
    }
    case "remove_exercise": {
      const weId = op.weId as number
      return {
        ...snap,
        workout_exercises: snap.workout_exercises.filter((we) => we.id !== weId),
        sets: snap.sets.filter((s) => s.workout_exercise_id !== weId),
      }
    }
    case "add_set": {
      const raw = op.row as Snapshot["sets"][number]
      const row: Snapshot["sets"][number] = {
        ...raw,
        is_position_pr: raw.is_position_pr ?? false,
        was_position_pr: raw.was_position_pr ?? false,
      }
      if (snap.sets.some((s) => s.id === row.id)) return snap
      return { ...snap, sets: [...snap.sets, row] }
    }
    case "log_planned_set":
    case "update_set": {
      const setId = op.setId as number
      const patch = op.patch as Partial<Snapshot["sets"][number]>
      const flip = op.op === "log_planned_set"
      return {
        ...snap,
        sets: snap.sets.map((s) =>
          s.id === setId
            ? {
                ...s,
                ...patch,
                ...(flip
                  ? {
                      is_planned: false,
                      // Older ops carry no time; the replay's is the best left.
                      created_at: patch.created_at ?? new Date().toISOString(),
                    }
                  : {}),
              }
            : s
        ),
      }
    }
    case "delete_set": {
      const setId = op.setId as number
      return { ...snap, sets: snap.sets.filter((s) => s.id !== setId) }
    }
    case "create_gym": {
      const row = op.row as Snapshot["gyms"][number]
      if (snap.gyms.some((g) => g.id === row.id)) return snap
      return { ...snap, gyms: [...snap.gyms, row] }
    }
    case "rename_gym": {
      // Logged by renameGym, which already refused a clash; replays the same
      // rewrite (workouts included).
      const id = op.id as number
      const newName = ((op.newName as string) ?? "").trim()
      if (!newName) return snap
      return renameGymIn(snap, id, newName)
    }
    case "delete_gym": {
      const id = op.id as number
      return { ...snap, gyms: snap.gyms.filter((g) => g.id !== id) }
    }
    case "set_exercise_note": {
      const weId = op.weId as number
      const text = ((op.text as string) ?? "").trim()
      return {
        ...snap,
        workout_exercises: snap.workout_exercises.map((we) =>
          we.id === weId ? { ...we, note: text } : we
        ),
      }
    }
    case "set_day_note": {
      const date = op.date as string
      const text = ((op.text as string) ?? "").trim()
      const without = (snap.day_notes ?? []).filter((n) => n.date !== date)
      if (!text) return { ...snap, day_notes: without }
      return { ...snap, day_notes: [...without, { date, text }] }
    }
    default:
      return snap
  }
}
