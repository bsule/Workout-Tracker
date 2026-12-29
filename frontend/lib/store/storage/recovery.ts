import type { BlobStorage, SnapshotStats } from "@lift/core/store/storage"
import { parse } from "@lift/core/store/blob"
import { snapshotStats } from "@lift/core/store/persist"

export type RestoreSlot = "previous" | "daily" | "undo"
export interface RestorePoint {
  bytes: Uint8Array
  stats: SnapshotStats
}
interface RecoveryData {
  current?: SnapshotStats
  previous?: RestorePoint
  daily?: RestorePoint
  /** Hidden: held aside until it is old enough for the daily slot. */
  next?: RestorePoint
  undo?: RestorePoint
}

const DAY = 86_400_000
/** Newest first: the order a damaged snapshot is recovered in. */
const RECOVERY_ORDER = ["previous", "next", "daily", "undo"] as const

/**
 * The copies after `old` stops being the current save. A mistake can reach the
 * current and previous copies within a minute, so the daily slot only takes a
 * copy that is itself a day old; `next` holds one aside until then. The same
 * rule as mobile's `write_restore_point` (crates/lift-native/src/storage.rs).
 */
function rotate(data: RecoveryData, old: RestorePoint, now: number): RecoveryData {
  // An unreadable time counts as very old.
  const saved = (copy: RestorePoint) => Date.parse(copy.stats.savedAt) || 0
  const dayOld = (copy: RestorePoint) => now - saved(copy) >= DAY
  const { previous, next, daily } = data
  const out = { ...data, previous: old }
  // With no daily copy yet, any older one will do.
  const ripe = [previous, next].find((copy) => copy && dayOld(copy)) ?? (daily ? undefined : previous ?? old)
  // A copy from the future was saved while the clock was wrong.
  if (ripe && (!daily || saved(daily) > now || saved(ripe) > saved(daily))) out.daily = ripe
  if (!next || dayOld(next) || saved(next) > now) out.next = old
  return out
}

const listeners = new Set<() => void>()
export function subscribeRestorePoints(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** One record per account; commit completion (not request success) is durability. */
async function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("lift-recovery", 1)
    request.onupgradeneeded = () => request.result.createObjectStore("accounts")
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function access<T>(path: string, update: ((data: RecoveryData) => RecoveryData) | null,
  select: (data: RecoveryData) => T): Promise<T> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const tx = db.transaction("accounts", update ? "readwrite" : "readonly")
    const store = tx.objectStore("accounts")
    const request = store.get(path)
    let result: T
    request.onsuccess = () => {
      const data: RecoveryData = request.result ?? {}
      result = select(data)
      if (update) store.put(update(data), path)
    }
    tx.oncomplete = () => {
      db.close()
      resolve(result)
      if (update) for (const listener of listeners) {
        try { listener() }
        catch (error) { console.error("Restore-point listener failed", error) }
      }
    }
    tx.onabort = tx.onerror = () => { db.close(); reject(tx.error ?? new Error("Could not save a restore point.")) }
  })
}

/** What a restore does with the undo slot. `save`: the replaced data goes in.
 * `keep`: it stays, for restores in a row. `swap`: the undo copy itself is
 * coming back and may exist nowhere else, so the slot is overwritten only once
 * that data is in place. */
export type UndoMode = "save" | "keep" | "swap"

/** Wraps either OPFS or IDB; recovery records always use transactional IDB.
 * The editor's lifetime Web Lock covers both stores. Copies are committed
 * before changing the main snapshot, including before destructive replaces. */
export class RecoveryStorage implements BlobStorage {
  private queue: Promise<unknown> = Promise.resolve()
  private skipRotation = false
  private holdingDaily = false
  private undoMode: UndoMode = "save"
  private replaced: RestorePoint | null = null
  private liveIsCopy = false
  /** The undo slot holds an unedited copy, not the user's own data. */
  undoIsCopy = false

  constructor(private readonly path: string, private readonly base: BlobStorage) {}

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn)
    this.queue = next.catch(() => undefined)
    return next
  }

  readSnapshot() { return this.base.readSnapshot() }
  hasSnapshot() {
    return this.enqueue(async () => (await this.base.hasSnapshot?.()) ?? false)
  }
  appendPending(line: string) { return this.enqueue(() => this.base.appendPending(line)) }
  readPending() { return this.enqueue(() => this.base.readPending()) }
  clearPending() { return this.enqueue(() => this.base.clearPending()) }

  list(): Promise<Partial<Record<RestoreSlot, SnapshotStats>>> {
    return this.enqueue(() => access(this.path, null, (data) => ({
      previous: data.previous?.stats, daily: data.daily?.stats, undo: data.undo?.stats,
    })))
  }

  readSlot(slot: RestoreSlot): Promise<Uint8Array | null> {
    return this.readPoint(slot).then((point) => point?.bytes ?? null)
  }

  readPoint(slot: (typeof RECOVERY_ORDER)[number]): Promise<RestorePoint | null> {
    return this.enqueue(() => access(this.path, null, (data) => data[slot] ?? null))
  }

  saveUndo(bytes: Uint8Array, stats: SnapshotStats): Promise<void> {
    const isCopy = this.liveIsCopy
    return this.enqueue(async () => {
      await access(this.path, (data) => ({ ...data, undo: { bytes, stats } }), () => undefined)
      this.undoIsCopy = isCopy
    })
  }

  beforeReplace(bytes: Uint8Array, stats: SnapshotStats): Promise<void> {
    if (this.undoMode === "save") return this.saveUndo(bytes, stats)
    if (this.undoMode === "swap") this.replaced = { bytes, stats }
    return Promise.resolve()
  }

  async restoring<T>(fn: () => Promise<T>, undoMode: UndoMode = "save", liveIsCopy = false): Promise<T> {
    this.holdingDaily = true
    this.liveIsCopy = liveIsCopy
    this.undoMode = undoMode
    this.replaced = null
    try {
      const result = await fn()
      const replaced = this.takeReplaced()
      if (replaced) {
        // The restore itself is done, so failing here must not report it as failed.
        await this.saveUndo(replaced.bytes, replaced.stats)
          .catch((error) => console.error("Undo copy not saved", error))
      }
      return result
    } finally {
      this.holdingDaily = false
      this.liveIsCopy = false
      this.undoMode = "save"
      this.replaced = null
    }
  }

  private takeReplaced() {
    const { replaced } = this
    this.replaced = null
    return replaced
  }

  snapshotCandidates() {
    return [() => this.readSnapshot(), ...RECOVERY_ORDER.map((slot) => async () => (await this.readPoint(slot))?.bytes ?? null)]
  }

  async discardSnapshotCopies(indexes: number[]) {
    if (indexes.includes(0)) this.skipRotation = true
    await this.enqueue(() => access(this.path, (data) => {
      const next = { ...data }
      for (const index of indexes) if (index > 0) delete next[RECOVERY_ORDER[index - 1]]
      return next
    }, () => undefined))
  }

  writeSnapshot(bytes: Uint8Array, stats?: SnapshotStats): Promise<void> {
    return this.enqueue(async () => {
      const old = this.skipRotation ? null : await this.base.readSnapshot()
      const metadata = await access(this.path, null, (data) => data.current)
      // Validate a legacy/current copy before it enters recovery history.
      // Once written through this adapter, its trusted metadata avoids decoding.
      let oldStats = metadata
      if (old && !oldStats) {
        try { oldStats = snapshotStats((await parse(old)).snapshot) }
        catch { /* A damaged legacy file must not replace a good restore point. */ }
      }
      const currentStats = stats ?? snapshotStats((await parse(bytes)).snapshot)
      const holdingDaily = this.holdingDaily
      await access(this.path, (data) => {
        if (!old || !oldStats) return data
        const point = { bytes: old, stats: oldStats }
        return holdingDaily ? { ...data, previous: point } : rotate(data, point, Date.now())
      }, () => undefined)
      await this.base.writeSnapshot(bytes, stats)
      await access(this.path, (data) => ({ ...data, current: currentStats }), () => undefined)
      this.skipRotation = false
    })
  }
}
