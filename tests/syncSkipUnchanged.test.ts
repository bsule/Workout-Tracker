/**
 * Sync uploads nothing when nothing changed since the last upload and the
 * cloud still holds it. Both sync paths: @lift/core (web) on the real store,
 * and the engine client (mobile).
 */
import { createHash } from "node:crypto"
import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  autoSync,
  clearSyncClock,
  CloudflareTransport,
  configureSyncClock,
  getSyncClock,
  sync as syncModule,
} from "@lift/core"
import { serialize, parse } from "@lift/core/store/blob"
import { addExerciseToWorkout, addSet, createWorkout, setDayNote, updateSet } from "@lift/core/store/mutations"
import { configure, hydrate, setStorageFactory, unload } from "@lift/core/store/persist"
import { getState } from "@lift/core/store/store"
import { EngineSyncService } from "../packages/engine-client/src/auto-sync"
import { HEAD_TIMEOUT_MS, SnapshotHttp } from "../packages/engine-client/src/snapshot-http"
import { EngineSync, type SyncEngine, type UploadMarker } from "../packages/engine-client/src/sync-client"
import { memoryStorage } from "./helpers/store"

/** The worker's wire behaviour: the etag is a hash of the stored bytes. */
function cloud() {
  const c = {
    bytes: null as Uint8Array | null,
    calls: [] as string[],
    head: "ok" as "ok" | "unsupported" | "offline" | "stalled",
    onHead: null as null | (() => void),
    etag: () => (c.bytes ? createHash("md5").update(c.bytes).digest("hex") : null),
    fetch: (async (_url: string, init: RequestInit = {}) => {
      const method = init.method ?? "GET"
      const headers = new Headers(init.headers)
      c.calls.push(method)
      if (method === "PUT") {
        const current = c.etag()
        const ok = current ? headers.get("If-Match") === `"${current}"` : headers.get("If-None-Match") === "*"
        if (!ok) return new Response(JSON.stringify({ etag: current }), { status: 412 })
        c.bytes = new Uint8Array((init.body as ArrayBuffer).slice(0))
        return new Response(JSON.stringify({ etag: c.etag(), quota: null }))
      }
      if (method === "HEAD") {
        c.onHead?.()
        if (c.head === "offline") throw new TypeError("offline")
        // Never answers: only the caller's abort ends it.
        if (c.head === "stalled") {
          return new Promise<Response>((_, reject) => init.signal!.addEventListener("abort", () => reject(new TypeError("aborted"))))
        }
        if (c.head === "unsupported") return new Response(null, { status: 405 })
      }
      if (!c.bytes) return new Response(null, { status: 204 })
      return new Response(method === "HEAD" ? null : c.bytes.slice(), { headers: { etag: `"${c.etag()}"` } })
    }) as typeof fetch,
  }
  return c
}

/** Runs `work` against a HEAD that never answers: nothing else may go out
 * before the timeout, and the sync goes on right after it. */
async function pastStalledHead(server: ReturnType<typeof cloud>, work: () => Promise<unknown>) {
  server.head = "stalled"
  server.calls.length = 0
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  try {
    const done = work()
    while (!server.calls.length) await new Promise((r) => setImmediate(r))
    await vi.advanceTimersByTimeAsync(HEAD_TIMEOUT_MS - 1)
    expect(server.calls.join(" ")).toBe("HEAD")
    await vi.advanceTimersByTimeAsync(1)
    await done
    return server.calls.join(" ")
  } finally {
    vi.useRealTimers()
  }
}

describe("web sync", () => {
  let server: ReturnType<typeof cloud>
  let deviceEtag: string | null
  let clockValue: string | null
  let account = 0
  const disks = new Map<string, ReturnType<typeof memoryStorage>>()
  setStorageFactory((path) => disks.get(path) ?? disks.set(path, memoryStorage()).get(path)!)

  /** What a page load does: a new transport, the clock and etag from disk. */
  async function open() {
    autoSync._resetAutoSyncState()
    configureSyncClock({
      async get() { return clockValue },
      async set(v) { clockValue = v },
      async clear() { clockValue = null },
    })
    const t = new CloudflareTransport({ apiBase: "https://x.test/api", getToken: () => "token", onEtagChange: (e) => { deviceEtag = e } })
    t.setEtag(deviceEtag)
    syncModule.configureSync(t)
    configure(`accounts/${account}`)
    await hydrate()
  }

  function log() {
    const w = createWorkout("2026-09-01").row
    const we = addExerciseToWorkout(w.id, 1)
    return addSet(we.id, { weight: 100, reps: 5 })
  }

  async function sync() {
    server.calls.length = 0
    const outcome = await autoSync.syncNow()
    return { outcome: outcome.kind, calls: server.calls.join(" ") }
  }

  beforeEach(async () => {
    await unload().catch(() => {})
    account++
    server = cloud()
    globalThis.fetch = server.fetch
    deviceEtag = null
    clockValue = null
    await open()
    log()
  })

  it("uploads once, then only asks for the cloud's etag", async () => {
    expect(await sync()).toEqual({ outcome: "pushed", calls: "PUT" })
    const at = getSyncClock().lastSyncedAt!
    await new Promise((r) => setTimeout(r, 5))
    expect(await sync()).toEqual({ outcome: "pushed", calls: "HEAD" })
    expect(getSyncClock().lastSyncedAt).toBeGreaterThan(at)
  })

  it("still skips after a restart", async () => {
    await sync()
    await unload()
    await open()
    expect(await sync()).toEqual({ outcome: "pushed", calls: "HEAD" })
  })

  it("uploads an edit, saved to disk or not, without asking first", async () => {
    await sync()
    setDayNote("2026-09-01", "new")
    await unload()
    await open()
    expect((await sync()).calls).toBe("PUT")
    updateSet(getState().snapshot.sets[0].id, { reps: 6 })
    expect((await sync()).calls).toBe("PUT")
    expect((await parse(server.bytes!)).snapshot.sets[0].reps).toBe(6)
  })

  it("does not count an edit made during the HEAD as synced", async () => {
    await sync()
    server.onHead = () => {
      server.onHead = null
      updateSet(getState().snapshot.sets[0].id, { reps: 9 })
    }
    expect((await sync()).calls).toBe("HEAD PUT")
    expect((await parse(server.bytes!)).snapshot.sets[0].reps).toBe(9)
  })

  it.each(["unsupported", "offline"] as const)("uploads as before when HEAD is %s", async (mode) => {
    await sync()
    server.head = mode
    expect((await sync()).calls).toBe("HEAD PUT")
  })

  it("gives a stalled HEAD a bounded wait, then does what it did without it", async () => {
    await sync()
    expect(await pastStalledHead(server, () => autoSync.syncNow())).toBe("HEAD PUT")
    expect(await pastStalledHead(server, () => autoSync.forcePush())).toBe("HEAD GET PUT")
  })

  it("takes the 412 path when the cloud moved, and uploads when it is empty", async () => {
    await sync()
    server.bytes = await serialize(getState().snapshot, "2000-01-01T00:00:00.000Z")
    expect(await sync()).toEqual({ outcome: "stale", calls: "HEAD PUT" })
    server.bytes = null
    expect((await sync()).calls).toBe("HEAD PUT")
  })

  it("forgets the last upload after a pull and after a sign-in", async () => {
    await sync()
    await autoSync.pullAndReplace()
    expect((await sync()).calls).toBe("PUT")
    clearSyncClock()
    expect((await sync()).calls).toBe("PUT")
  })

  it("force pushes with HEAD, downloading only when HEAD does not answer", async () => {
    for (const [mode, calls] of [["ok", "HEAD PUT"], ["unsupported", "HEAD GET PUT"]] as const) {
      server.bytes = new Uint8Array([1, 2, 3])
      server.head = mode
      server.calls.length = 0
      await autoSync.forcePush()
      expect(server.calls.join(" ")).toBe(calls)
      expect((await parse(server.bytes!)).snapshot.sets).toHaveLength(1)
    }
    server.head = "ok"
    expect((await sync()).calls).toBe("HEAD")
  })
})

describe("engine sync", () => {
  function phone() {
    const server = cloud()
    // Follows lift-engine/src/sync.rs: a commit sets dirty, an upload of the
    // current revision clears it.
    const local = { data: "a", revision: 1, etag: null as string | null, dirty: true }
    const engine: SyncEngine = {
      syncState: async () => ({ etag: local.etag, dirty: local.dirty }),
      prepareUpload: async (now) => ({ bytes: new TextEncoder().encode(`${now}|${local.data}|8bytes-trailer-${local.data}`), generation: 1, revision: local.revision, etag: local.etag, deviceId: "install" }),
      acknowledgePush: async (_g, revision, _e, etag) => { local.etag = etag; local.dirty = revision !== local.revision },
      replaceSnapshot: async (_b, _g, _r, etag) => { local.etag = etag; local.dirty = false },
    }
    let tick = 0
    let marker: UploadMarker | null = null
    const sync = new EngineSync(engine, new SnapshotHttp("https://x.test/api", "token", server.fetch), () => `t${tick++}`)
    const service = new EngineSyncService({
      connection: () => ({ sync, version: async () => ({ generation: 1, revision: local.revision }), workoutCount: async () => 1 }),
      clock: {
        load: async () => {},
        lastSyncedAt: () => null,
        hasConflict: () => false,
        markSynced: (_at, uploaded) => { marker = uploaded ?? null },
        markCloudNewer: () => {},
        uploaded: () => marker,
      },
      describe: async () => ({ exportedAt: null, workoutCount: 0, setCount: 0, customExerciseCount: 0, gymCount: 0 }),
    })
    const edit = () => { local.data += "x"; local.revision++; local.dirty = true }
    const run = async () => {
      server.calls.length = 0
      const outcome = await service.syncNow()
      return { outcome: outcome.kind, calls: server.calls.join(" ") }
    }
    return { server, local, service, edit, run }
  }

  it("uploads once, then only asks for the cloud's etag", async () => {
    const p = phone()
    expect(await p.run()).toEqual({ outcome: "pushed", calls: "PUT" })
    expect(await p.run()).toEqual({ outcome: "pushed", calls: "HEAD" })
  })

  it("uploads a commit without asking first", async () => {
    const p = phone()
    await p.run()
    p.edit()
    expect((await p.run()).calls).toBe("PUT")
  })

  it("uploads data that changed without a commit (a repair, an app update)", async () => {
    const p = phone()
    await p.run()
    p.local.data = "repaired"
    expect((await p.run()).calls).toBe("PUT")
  })

  it("does not count a commit made during the HEAD as synced", async () => {
    const p = phone()
    await p.run()
    p.server.onHead = () => { p.server.onHead = null; p.edit() }
    expect((await p.run()).calls).toBe("HEAD PUT")
    expect(p.local.dirty).toBe(false)
  })

  it.each(["unsupported", "offline"] as const)("uploads as before when HEAD is %s", async (mode) => {
    const p = phone()
    await p.run()
    p.server.head = mode
    expect((await p.run()).calls).toBe("HEAD PUT")
  })

  it("gives a stalled HEAD a bounded wait, then does what it did without it", async () => {
    const p = phone()
    await p.run()
    expect(await pastStalledHead(p.server, () => p.service.syncNow())).toBe("HEAD PUT")
    expect(await pastStalledHead(p.server, () => p.service.forcePush())).toBe("HEAD GET PUT")
  })

  it("takes the 412 path when the cloud moved", async () => {
    const p = phone()
    await p.run()
    p.server.bytes = new Uint8Array([9])
    expect(await p.run()).toEqual({ outcome: "stale", calls: "HEAD PUT" })
  })

  it("forgets the last upload after taking the cloud copy", async () => {
    const p = phone()
    await p.run()
    await p.service.pullAndReplace()
    expect((await p.run()).calls).toBe("PUT")
  })

  it("force pushes with HEAD, downloading only when HEAD does not answer", async () => {
    for (const [mode, calls] of [["ok", "HEAD PUT"], ["unsupported", "HEAD GET PUT"]] as const) {
      const p = phone()
      p.server.bytes = new Uint8Array([9])
      p.server.head = mode
      p.server.calls.length = 0
      await p.service.forcePush()
      expect(p.server.calls.join(" ")).toBe(calls)
    }
  })
})
