/**
 * A minimal cloud behind `fetch`: one blob and its etag. A PUT whose If-Match
 * is not the current etag is refused with 412, as the worker does.
 */
export function installFakeCloud() {
  const realFetch = globalThis.fetch
  let version = 0
  const cloud = {
    current: null as { bytes: Uint8Array; etag: string } | null,
    /** Store a copy as a new version, as another device's push would. */
    put(bytes: Uint8Array) {
      cloud.current = { bytes, etag: `v${++version}` }
    },
    restore() {
      globalThis.fetch = realFetch
    },
  }
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!String(input).endsWith("/sync/snapshot")) return new Response(null, { status: 404 })
    const current = cloud.current
    if (!init?.method || init.method === "GET" || init.method === "HEAD") {
      if (!current) return new Response(null, { status: 204 })
      return new Response(current.bytes, { status: 200, headers: { etag: `"${current.etag}"` } })
    }
    const headers = new Headers(init.headers)
    const etag = current?.etag ?? null
    const ok = headers.get("If-None-Match") === "*"
      ? etag == null
      : headers.get("If-Match")?.replace(/"/g, "") === etag
    if (!ok) return Response.json({ etag }, { status: 412 })
    cloud.put(new Uint8Array(init.body as ArrayBuffer))
    return Response.json({ etag: cloud.current!.etag, quota: { used: 1, limit: 5, remaining: 4, resets_at: "2026-01-02T00:00:00Z" } })
  }) as typeof fetch
  return cloud
}
