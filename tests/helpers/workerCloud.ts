/**
 * The worker's wire behaviour behind `fetch`, with its real conditional write
 * (ownWrite.ts, so a lost reply is recovered as in production). The etag is a
 * hash of the stored bytes, as in R2.
 */
import { createHash } from "node:crypto"
import { putSnapshot, type SnapshotBucket } from "../../cloudflare/src/sync/ownWrite"

const etagOf = (bytes: Uint8Array) => createHash("md5").update(bytes).digest("hex")

export function workerCloud() {
  let object: { bytes: Uint8Array; etag: string; customMetadata?: Record<string, string> } | null = null
  const bucket: SnapshotBucket = {
    async put(_key, body, options) {
      const only = options.onlyIf
      const ok = only instanceof Headers
        ? only.has("if-match") ? only.get("if-match") === `"${object?.etag}"` : object === null
        : only.etagMatches === object?.etag
      if (!ok) return null
      const bytes = new Uint8Array(body.slice(0))
      object = { bytes, etag: etagOf(bytes), customMetadata: options.customMetadata }
      return { etag: object.etag }
    },
    async head() {
      return object && { etag: object.etag, customMetadata: object.customMetadata }
    },
  }
  const cloud = {
    calls: [] as string[],
    /** One-shot: the next PUT is stored but its reply never arrives. */
    loseReply: false,
    head: "ok" as "ok" | "unsupported" | "offline" | "stalled",
    /** One-shot: runs while the next HEAD is in flight. */
    onHead: null as null | (() => unknown),
    bytes: () => object?.bytes ?? null,
    etag: () => object?.etag ?? null,
    wipe: () => { object = null },
    /** Another client's write, with no device labels. */
    set: (bytes: Uint8Array) => { object = { bytes, etag: etagOf(bytes) } },
    fetch: (async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? "GET"
      const headers = new Headers(init.headers)
      cloud.calls.push(method)
      if (method === "PUT") {
        const outcome = await putSnapshot(bucket, "k", (init.body as ArrayBuffer).slice(0), {
          ifMatch: headers.get("If-Match") ?? undefined,
          ifNoneMatch: headers.get("If-None-Match") ?? undefined,
          device: new URL(url).searchParams.get("device"),
        })
        if (cloud.loseReply) {
          cloud.loseReply = false
          throw new TypeError("reply lost")
        }
        return outcome.ok
          ? Response.json({ etag: outcome.etag, quota: null })
          : Response.json({ etag: outcome.remoteEtag }, { status: 412 })
      }
      if (method === "HEAD") {
        const during = cloud.onHead
        cloud.onHead = null
        await during?.()
        if (cloud.head === "offline") throw new TypeError("offline")
        // Never answers: only the caller's abort ends it.
        if (cloud.head === "stalled") {
          return new Promise<Response>((_, reject) => init.signal!.addEventListener("abort", () => reject(new TypeError("aborted"))))
        }
        if (cloud.head === "unsupported") return new Response(null, { status: 405 })
      }
      if (!object) return new Response(null, { status: 204 })
      return new Response(method === "HEAD" ? null : object.bytes.slice(), { headers: { etag: `"${object.etag}"` } })
    }) as typeof fetch,
  }
  return cloud
}

/** Seeded, so a failing run can be replayed. */
export function random(seed: number) {
  const next = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32
  return {
    int: (n: number) => Math.floor(next() * n),
    pick: <T>(list: readonly T[]) => list[Math.floor(next() * list.length)],
  }
}
