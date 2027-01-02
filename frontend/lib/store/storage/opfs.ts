import type { BlobStorage } from "@lift/core/store/storage"
import { deleteIdbStore, IdbStorage } from "./idb"

const SNAPSHOT_NAME = "snapshot.json.gz"
const PENDING_NAME = "pending.log"

export function isOpfsAvailable(): boolean {
  if (typeof navigator === "undefined") return false
  // Every write goes through createWritable(). A browser with OPFS but without
  // it would read fine and save nothing, so it gets IndexedDB instead.
  return Boolean(
    typeof navigator.storage?.getDirectory === "function" &&
      typeof FileSystemFileHandle !== "undefined" &&
      typeof FileSystemFileHandle.prototype?.createWritable === "function"
  )
}

/**
 * OPFS-backed storage.
 *
 * **Why we re-resolve the directory handle on every operation.** A previous
 * version cached `Promise<FileSystemDirectoryHandle>` for the lifetime of the
 * instance. That handle could be silently invalidated by Turbopack hot
 * reloads, browser GC, or the user clearing site data; subsequent calls
 * 404'd with NotFoundError and writes silently dropped. Re-resolving via
 * `navigator.storage.getDirectory()` + walking the sub-path on each call is
 * sub-millisecond (browsers internally cache the root handle) and eliminates
 * the entire stale-handle bug class. Hot reload can't invalidate a handle
 * that doesn't outlive a single operation.
 *
 * **Concurrent writes.** `appendPending` is read-modify-write — concurrent
 * callers used to race and lose entries. Writes now serialize through a
 * per-instance promise queue. Failed writes don't poison the queue.
 */
export class OpfsStorage implements BlobStorage {
  private writeQueue: Promise<unknown> = Promise.resolve()

  constructor(private readonly subPath: string) {}

  /** Always resolves a fresh handle. Don't cache this. */
  private async dir(): Promise<FileSystemDirectoryHandle> {
    let handle = await navigator.storage.getDirectory()
    for (const part of this.subPath.split("/").filter(Boolean)) {
      handle = await handle.getDirectoryHandle(part, { create: true })
    }
    return handle
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.writeQueue.then(() => fn())
    this.writeQueue = next.catch(() => undefined)
    return next
  }

  async readSnapshot(): Promise<Uint8Array | null> {
    try {
      const dir = await this.dir()
      const fh = await dir.getFileHandle(SNAPSHOT_NAME, { create: false })
      const file = await fh.getFile()
      if (file.size === 0) return null
      const buf = await file.arrayBuffer()
      return new Uint8Array(buf)
    } catch (e) {
      if (isNotFound(e)) return null
      throw e
    }
  }

  async hasSnapshot(): Promise<boolean> {
    const dir = await findDir(await navigator.storage.getDirectory(), this.subPath)
    return dir != null && (await readFileOrNull(dir, SNAPSHOT_NAME)) != null
  }

  async writeSnapshot(bytes: Uint8Array): Promise<void> {
    return this.enqueue(async () => {
      const dir = await this.dir()
      const fh = await dir.getFileHandle(SNAPSHOT_NAME, { create: true })
      const writable = await fh.createWritable()
      await writable.write(new Blob([new Uint8Array(bytes)]))
      await writable.close()
    })
  }

  async appendPending(line: string): Promise<void> {
    return this.enqueue(async () => {
      const dir = await this.dir()
      const fh = await dir.getFileHandle(PENDING_NAME, { create: true })
      const file = await fh.getFile()
      const existing = file.size ? await file.text() : ""
      const writable = await fh.createWritable()
      await writable.write(existing + line + "\n")
      await writable.close()
    })
  }

  // Enqueued: hydrate() reads, replays, then clears. An append landing between
  // an unqueued read and the queued clearPending is lost on truncate.
  async readPending(): Promise<string[]> {
    return this.enqueue(async () => {
      try {
        const dir = await this.dir()
        const fh = await dir.getFileHandle(PENDING_NAME, { create: false })
        const file = await fh.getFile()
        if (file.size === 0) return []
        const text = await file.text()
        return text.split("\n").filter((l) => l.length > 0)
      } catch (e) {
        if (isNotFound(e)) return []
        throw e
      }
    })
  }

  async clearPending(): Promise<void> {
    return this.enqueue(async () => {
      const dir = await this.dir()
      const fh = await dir.getFileHandle(PENDING_NAME, { create: true })
      const writable = await fh.createWritable()
      await writable.write(new Uint8Array(0))
      await writable.close()
    })
  }
}

function isNotFound(e: unknown): boolean {
  return e instanceof DOMException && e.name === "NotFoundError"
}

/** The directory at `subPath`, or null when any part of it is missing. */
async function findDir(
  root: FileSystemDirectoryHandle,
  subPath: string
): Promise<FileSystemDirectoryHandle | null> {
  let handle = root
  for (const part of subPath.split("/").filter(Boolean)) {
    try {
      handle = await handle.getDirectoryHandle(part, { create: false })
    } catch (e) {
      if (isNotFound(e)) return null
      throw e
    }
  }
  return handle
}

async function readFileOrNull(
  dir: FileSystemDirectoryHandle,
  name: string
): Promise<Blob | null> {
  try {
    const fh = await dir.getFileHandle(name, { create: false })
    const file = await fh.getFile()
    return file.size ? file : null
  } catch (e) {
    if (isNotFound(e)) return null
    throw e
  }
}

async function writeFile(dir: FileSystemDirectoryHandle, name: string, data: Blob) {
  const fh = await dir.getFileHandle(name, { create: true })
  const writable = await fh.createWritable()
  await writable.write(data)
  await writable.close()
}

async function writeStore(
  root: FileSystemDirectoryHandle,
  subPath: string,
  snapshot: Blob | null,
  pending: Blob
) {
  let to = root
  for (const part of subPath.split("/").filter(Boolean)) {
    to = await to.getDirectoryHandle(part, { create: true })
  }
  await writeFile(to, PENDING_NAME, pending)
  if (snapshot) await writeFile(to, SNAPSHOT_NAME, snapshot)
}

/**
 * Moves an OPFS store from `fromSubPath` to `toSubPath` (see
 * adoptLegacyWebStore). OPFS has no portable rename, so it copies, then
 * deletes the old directory. The crash log is copied before the snapshot and
 * "moved" means the new snapshot exists, so a copy cut short runs again on the
 * next load instead of leaving a store with a crash log and no snapshot.
 */
export async function adoptLegacyOpfsStore(
  fromSubPath: string,
  toSubPath: string
): Promise<boolean> {
  const root = await navigator.storage.getDirectory()
  const existing = await findDir(root, toSubPath)
  if (existing && (await readFileOrNull(existing, SNAPSHOT_NAME))) return false
  const from = await findDir(root, fromSubPath)
  if (!from) return false
  const snapshot = await readFileOrNull(from, SNAPSHOT_NAME)
  const pending = await readFileOrNull(from, PENDING_NAME)
  if (!snapshot && !pending) return false

  await writeStore(root, toSubPath, snapshot, pending ?? new Blob([]))

  const parts = fromSubPath.split("/").filter(Boolean)
  const parent = await findDir(root, parts.slice(0, -1).join("/"))
  await parent?.removeEntry(parts[parts.length - 1], { recursive: true })
  return true
}

/**
 * Moves an IndexedDB store into OPFS, for a browser that gained OPFS writes in
 * an update. Same order and same "moved" rule as adoptLegacyOpfsStore. An OPFS
 * store with anything in it is never overwritten, except a crash log alone
 * when the IndexedDB store has a snapshot: that is this copy, cut short.
 */
export async function moveIdbStoreToOpfs(
  fromSubPath: string,
  toSubPath: string
): Promise<boolean> {
  const root = await navigator.storage.getDirectory()
  const existing = await findDir(root, toSubPath)
  if (existing && (await readFileOrNull(existing, SNAPSHOT_NAME))) return false
  const from = new IdbStorage(fromSubPath)
  const snapshot = await from.readSnapshot()
  const pending = await from.readPending()
  if (!snapshot && pending.length === 0) return false
  if (!snapshot && existing && (await readFileOrNull(existing, PENDING_NAME))) return false

  await writeStore(
    root,
    toSubPath,
    snapshot && new Blob([new Uint8Array(snapshot)]),
    new Blob(pending.map((line) => line + "\n"))
  )
  await deleteIdbStore(fromSubPath)
  return true
}
