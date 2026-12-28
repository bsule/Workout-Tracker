/**
 * The boundary between the local-first store, which stays the source of truth,
 * and the cloud copy. A host installs a transport with configureSync();
 * CloudflareTransport is the one the web uses. The blob format is the
 * snapshot's (see store/blob.ts).
 */

import { serialize } from "../store/blob"
import type { Snapshot } from "../store/schema"

export interface SyncTransport {
  pushSnapshot(bytes: Uint8Array): Promise<{ etag: string }>
  pullSnapshot(): Promise<{ bytes: Uint8Array; etag: string } | null>
  close?(): void
}

let transport: SyncTransport | null = null
let session = 0

export function configureSync(t: SyncTransport | null) {
  if (transport !== t) transport?.close?.()
  session++
  transport = t
}

export function captureSyncSession() {
  if (!transport) throw new Error("sync transport not configured")
  const captured = session
  const current = transport
  return { transport: current, check() {
    if (captured !== session) throw new Error("The sync account changed during the operation.")
  } }
}

export function isSyncConfigured(): boolean {
  return transport !== null
}

export async function pushNow(
  snapshot: Snapshot
): Promise<{ etag: string; stamp: string; bytes: Uint8Array }> {
  const operation = captureSyncSession()
  const stamp = new Date().toISOString()
  const bytes = await serialize(snapshot, stamp)
  operation.check()
  const result = await operation.transport.pushSnapshot(bytes)
  operation.check()
  return { etag: result.etag, stamp, bytes }
}

/**
 * Internal: returns the raw remote bytes + etag without parsing. A
 * CloudflareTransport adopts the cloud etag on this pull, so only call it when
 * that is wanted (forcePush, which overwrites the cloud next). To take the
 * cloud copy, download with previewSnapshot() and adopt the etag only after
 * the replace succeeds (see autoSync.pullAndReplace / applyRemoteBytes).
 */
export async function _internalPullBytes(): Promise<{ bytes: Uint8Array; etag: string } | null> {
  const operation = captureSyncSession()
  const result = await operation.transport.pullSnapshot()
  operation.check()
  return result
}

/** Returns the currently configured transport, or null. */
export function getTransport(): SyncTransport | null {
  return transport
}
