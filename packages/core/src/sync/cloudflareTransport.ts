/**
 * SyncTransport backed by the lift-api Worker (Hono on Cloudflare).
 *
 * Wire format:
 *   GET  /api/sync/snapshot          → 200 raw bytes + ETag header, or 204
 *   HEAD /api/sync/snapshot          → the same status and ETag, no body
 *   PUT  /api/sync/snapshot?device=  → 200 { etag, quota }, 412 stale { etag, quota }, 428 missing precondition, 429 over limit
 *   GET  /api/sync/quota             → 200 { used, limit, remaining, resets_at }
 *
 * Auth: Authorization: Token <hex>.
 *
 * Push is rate-limited server-side (5/day per user, UTC). Failed pushes
 * (412) don't count against the budget. Pulls are unrestricted.
 */

import type { SyncTransport } from "./index"

export interface Quota {
  used: number
  limit: number
  remaining: number
  resets_at: string
}

export class StaleSnapshotError extends Error {
  /**
   * The etag the server holds now, when it reports one. Callers key a
   * "cloud is newer" prompt on it so the user is asked once per distinct
   * cloud version. Null when the server does not say.
   */
  remoteEtag: string | null
  constructor(remoteEtag: string | null = null) {
    super("Remote snapshot has changed; pull and retry.")
    this.name = "StaleSnapshotError"
    this.remoteEtag = remoteEtag
  }
}

export class SyncQuotaExceededError extends Error {
  quota: Quota
  constructor(quota: Quota) {
    super(`Daily sync limit reached (${quota.limit}/day). Resets at ${quota.resets_at}.`)
    this.name = "SyncQuotaExceededError"
    this.quota = quota
  }
}

export interface CloudflareTransportOptions {
  apiBase: string
  getToken: () => string | null | Promise<string | null>
  /**
   * Called whenever the etag the transport believes is current changes
   * (after push, pull, or explicit setEtag). Hosts can persist it so the
   * next session doesn't false-positive on "cloud is newer" the first
   * time the user pushes — see autoSync.syncNow().
   */
  onEtagChange?: (etag: string | null) => void
  /**
   * This install's id, sent with every push. It lets the worker accept a
   * retry that was refused only by this device's own earlier push whose reply
   * never arrived (cloudflare/src/sync/ownWrite.ts). Optional: without it a
   * push behaves exactly as before. See createDeviceIdSource().
   */
  getDeviceId?: () => string | null | Promise<string | null>
}

/** HEAD only saves an upload, so it gets this long (a cold one takes about
 * 1.2s on a 400 ms, 400 kbps link) before the sync goes on without it. */
export const HEAD_TIMEOUT_MS = 3000

export class CloudflareTransport implements SyncTransport {
  private readonly apiBase: string
  private readonly getToken: CloudflareTransportOptions["getToken"]
  private readonly onEtagChange?: CloudflareTransportOptions["onEtagChange"]
  private readonly getDeviceId?: CloudflareTransportOptions["getDeviceId"]
  private lastEtag: string | null = null
  private readonly abort = new AbortController()
  close(): void { this.abort.abort() }
  private check(): void {
    if (this.abort.signal.aborted) throw new Error("Sync session closed.")
  }

  constructor(opts: CloudflareTransportOptions) {
    this.apiBase = opts.apiBase.replace(/\/+$/, "")
    this.getToken = opts.getToken
    this.onEtagChange = opts.onEtagChange
    this.getDeviceId = opts.getDeviceId
  }

  setEtag(etag: string | null): void {
    this.check()
    if (this.lastEtag === etag) return
    this.lastEtag = etag
    this.onEtagChange?.(etag)
  }

  getEtag(): string | null {
    return this.lastEtag
  }

  async getQuota(): Promise<Quota> {
    const headers = await this.authHeaders()
    const res = await fetch(`${this.apiBase}/sync/quota`, { headers, signal: this.abort.signal })
    if (!res.ok) throw new Error(`getQuota failed: ${res.status}`)
    const quota = (await res.json()) as Quota
    this.check()
    return quota
  }

  async pullSnapshot(): Promise<{ bytes: Uint8Array; etag: string } | null> {
    const result = await this.previewSnapshot()
    this.setEtag(result?.etag ?? null)
    return result
  }

  async previewSnapshot(): Promise<{ bytes: Uint8Array; etag: string } | null> {
    const headers = await this.authHeaders()
    const res = await fetch(`${this.apiBase}/sync/snapshot`, { headers, signal: this.abort.signal })
    this.check()
    if (res.status === 204) {
      return null
    }
    if (!res.ok) throw new Error(`pull failed: ${res.status}`)
    const etag = stripQuotes(res.headers.get("etag") ?? "")
    const buffer = await res.arrayBuffer()
    this.check()
    const bytes = new Uint8Array(buffer)
    return { bytes, etag }
  }

  /**
   * The cloud's current version without downloading it: its etag, null when
   * the cloud is empty, undefined when HEAD does not answer (the caller then
   * does what it did without it). Never adopts the etag.
   */
  async headSnapshot(): Promise<string | null | undefined> {
    const headers = await this.authHeaders()
    const abort = new AbortController()
    const stop = () => abort.abort()
    this.abort.signal.addEventListener("abort", stop)
    const timer = setTimeout(stop, HEAD_TIMEOUT_MS)
    try {
      const res = await fetch(`${this.apiBase}/sync/snapshot`, {
        method: "HEAD",
        headers,
        signal: abort.signal,
      })
      this.check()
      if (res.status === 204) return null
      const etag = res.ok ? res.headers.get("etag") : null
      // A weak tag cannot be used in If-Match.
      return etag && !etag.startsWith("W/") ? stripQuotes(etag) : undefined
    } catch {
      this.check()
      return undefined
    } finally {
      clearTimeout(timer)
      this.abort.signal.removeEventListener("abort", stop)
    }
  }

  async pushSnapshot(bytes: Uint8Array): Promise<{ etag: string }> {
    const headers = await this.authHeaders()
    headers.set("Content-Type", "application/octet-stream")
    if (this.lastEtag) {
      headers.set("If-Match", `"${this.lastEtag}"`)
    } else {
      headers.set("If-None-Match", "*")
    }

    const body = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength
    ) as ArrayBuffer
    // A query parameter, not a header: a worker that does not know it ignores
    // it, where an unknown header would fail the browser's CORS preflight.
    const device = await this.deviceId()
    this.check()
    const query = device ? `?device=${encodeURIComponent(device)}` : ""
    const res = await fetch(`${this.apiBase}/sync/snapshot${query}`, {
      method: "PUT",
      headers,
      body,
      signal: this.abort.signal,
    })
    this.check()

    if (res.status === 412) {
      const data = (await res.json().catch(() => null)) as {
        etag?: string | null
      } | null
      throw new StaleSnapshotError(
        typeof data?.etag === "string" ? stripQuotes(data.etag) : null
      )
    }
    if (res.status === 429) {
      const data = (await res.json().catch(() => null)) as { quota?: Quota } | null
      if (data?.quota) {
        throw new SyncQuotaExceededError(data.quota)
      }
      throw new Error("rate limited")
    }
    if (!res.ok) throw new Error(`push failed: ${res.status}`)
    const data = (await res.json()) as { etag: string; quota: Quota }
    this.check()
    this.setEtag(data.etag)
    return { etag: data.etag }
  }

  private async deviceId(): Promise<string | null> {
    if (!this.getDeviceId) return null
    try {
      return (await this.getDeviceId()) || null
    } catch {
      // No id costs only the lost-reply recovery, never the push.
      return null
    }
  }

  private async authHeaders(): Promise<Headers> {
    const token = await this.getToken()
    this.check()
    const headers = new Headers()
    if (token) headers.set("Authorization", `Token ${token}`)
    return headers
  }
}

function stripQuotes(s: string): string {
  return s.replace(/^"/, "").replace(/"$/, "")
}
