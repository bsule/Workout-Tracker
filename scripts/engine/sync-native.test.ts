/**
 * The skip-unchanged sync path against the real native engine (release build),
 * through the real EngineClient, EngineDataApi, EngineSync, sync service and
 * sync clock. Only the Expo bridge is replaced, by
 * crates/lift-native/examples/sync_bridge.rs.
 *
 *   npx vitest run --config scripts/engine/vitest.config.mts sync-native
 */
import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from "node:child_process"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { afterEach, beforeAll, describe, expect, it } from "vitest"
import { parse, serialize } from "../../packages/core/src/store/blob"
import {
  configureSyncClock,
  getSyncClock,
  hasCloudConflict,
  loadSyncClock,
  markCloudNewer,
  markSynced,
} from "../../packages/core/src/sync/syncClock"
import { EngineSyncService } from "../../packages/engine-client/src/auto-sync"
import { EngineDataApi, type DataTransport } from "../../packages/engine-client/src/data-api"
import { EngineClient, type EngineTransport } from "../../packages/engine-client/src/index"
import { SnapshotHttp } from "../../packages/engine-client/src/snapshot-http"
import { EngineSync } from "../../packages/engine-client/src/sync-client"
import { random, workerCloud } from "../../tests/helpers/workerCloud"

const NOW = "2026-09-01T12:00:00.000Z"
let cargoTarget = "target"

beforeAll(() => {
  execFileSync("cargo", ["build", "--release", "--locked", "-p", "lift-native", "--example", "sync_bridge"], { stdio: "inherit" })
  cargoTarget = process.env.CARGO_TARGET_DIR ?? "target"
}, 600_000)

class Bridge {
  private child: ChildProcessWithoutNullStreams
  private waiting: ((line: string) => void)[] = []
  constructor() {
    this.child = spawn(join(cargoTarget, "release/examples/sync_bridge"))
    createInterface({ input: this.child.stdout }).on("line", (line) => this.waiting.shift()!(line))
  }
  /** The bridge answers in order, so each call takes the next line. */
  async call<T = any>(op: string, args: object = {}): Promise<T> {
    const line = new Promise<string>((resolve) => this.waiting.push(resolve))
    this.child.stdin.write(JSON.stringify({ ...args, op }) + "\n")
    const reply = JSON.parse(await line)
    if ("error" in reply) throw new Error(reply.error)
    return reply.ok
  }
  kill() {
    this.child.kill()
  }
}

const bridges: Bridge[] = []
afterEach(() => {
  for (const b of bridges.splice(0)) b.kill()
})

/** One phone: its database directory, its sync clock and a cloud. */
async function phone() {
  const dir = mkdtempSync(join(tmpdir(), "lift-sync-native-"))
  const cloud = workerCloud()
  const file = join(dir, "bytes")
  let clockValue: string | null = null
  let sequence = 0
  let stamps = 0
  let app!: Awaited<ReturnType<typeof open>>

  async function open() {
    const bridge = new Bridge()
    bridges.push(bridge)
    const opened = await bridge.call("open", { path: join(dir, "engine.sqlite"), now: NOW })
    const read = async (op: string, args: object) => {
      await bridge.call(op, { ...args, file })
      return new Uint8Array(readFileSync(file))
    }
    const transport: EngineTransport = {
      query: (query) => bridge.call("query", { query }),
      execute: (id, generation, command, now, today) => bridge.call("execute", { id, generation, command, now, today }),
      close: () => bridge.call("shutdown"),
    }
    const data = {
      importFile: (request) => bridge.call("import_file", { request }),
      prepareUpload: async (now) => {
        const meta = await bridge.call("prepare_upload", { now, file })
        return { ...meta, bytes: new Uint8Array(readFileSync(file)) }
      },
      replaceSnapshot: (bytes, generation, revision, etag, now) => {
        writeFileSync(file, bytes)
        return bridge.call("replace_snapshot", { file, generation, revision, etag, now })
      },
      acknowledgePush: (generation, revision, expected, etag, now) => bridge.call("acknowledge_push", { generation, revision, expected, etag, now }),
      snapshotBytes: (now) => read("snapshot_bytes", { now }),
      backupBytes: async (slot) => ((await bridge.call("backup_bytes", { slot, file })) ? new Uint8Array(readFileSync(file)) : null),
      saveRestorePoint: (now) => bridge.call("save_restore_point", { now }),
      syncState: () => bridge.call("sync_state"),
    } as DataTransport
    const client = new EngineClient(transport, opened.generation, opened.revision)
    const api = new EngineDataApi(client, data, `session${++sequence}`, () => new Date(NOW))
    configureSyncClock({
      async get() { return clockValue },
      async set(v) { clockValue = v },
      async clear() { clockValue = null },
    })
    await loadSyncClock()
    const sync = new EngineSync(
      api,
      new SnapshotHttp("https://x.test/api", "token", cloud.fetch),
      () => new Date(Date.parse(NOW) + ++stamps * 1000).toISOString()
    )
    // The same clock binding as mobile/src/sync/engineSync.ts.
    const service = new EngineSyncService({
      connection: () => ({ sync, version: () => api.currentVersion(), workoutCount: async () => 1 }),
      clock: {
        load: loadSyncClock,
        lastSyncedAt: () => getSyncClock().lastSyncedAt,
        hasConflict: hasCloudConflict,
        markSynced,
        uploaded: () => getSyncClock().uploaded,
        markCloudNewer,
      },
      describe: async () => ({ exportedAt: null, workoutCount: 0, setCount: 0, customExerciseCount: 0, gymCount: 0 }),
    })
    return { bridge, client, api, data, service }
  }

  app = await open()

  const run = (command: object) =>
    app.client.execute(`c${++sequence}-${Math.random()}`, command, NOW, "2026-09-01")
  const decoded = async (bytes: Uint8Array) => ({ ...(await parse(bytes)).snapshot, exported_at: "" })
  const local = async () => decoded(await app.client.observe(() => app.data.snapshotBytes(NOW)))

  return {
    cloud,
    run,
    local,
    get app() { return app },
    log: (exercise_id: number, day: number, reps: number) =>
      run({ op: "log_set", date: `2026-08-${String(day).padStart(2, "0")}`, exercise_id, input: { weight: 100, reps } }),
    note: (text: string) => run({ op: "set_day_note", date: "2026-08-01", text }),
    state: () => app.api.syncState(),
    async restart() {
      await app.client.close()
      app.bridge.kill()
      app = await open()
    },
    async sync() {
      cloud.calls.length = 0
      const outcome = await app.service.syncNow()
      return { outcome: outcome.kind, calls: cloud.calls.join(" ") }
    },
    async expectInStep() {
      expect(await decoded(cloud.bytes()!)).toEqual(await local())
    },
    /** Another device adds a note on top of the cloud copy. */
    async otherDevicePushes(text: string) {
      const base = cloud.bytes() ? (await parse(cloud.bytes()!)).snapshot : (await local())
      const theirs = await serialize({ ...base, day_notes: [{ date: "2026-07-01", text }] })
      const etag = cloud.etag()
      await cloud.fetch("https://x.test/api/sync/snapshot?device=device-other-1", {
        method: "PUT",
        headers: etag ? { "If-Match": `"${etag}"` } : { "If-None-Match": "*" },
        body: theirs.buffer.slice(theirs.byteOffset, theirs.byteOffset + theirs.byteLength) as ArrayBuffer,
      })
    },
  }
}

async function synced() {
  const p = await phone()
  await p.log(1, 1, 5)
  expect(await p.sync()).toEqual({ outcome: "pushed", calls: "PUT" })
  return p
}

describe("dirty flag and skip on the native engine", () => {
  it("is dirty after an edit and uploads without asking first", async () => {
    const p = await synced()
    await p.note("edit")
    expect((await p.state()).dirty).toBe(true)
    expect((await p.sync()).calls).toBe("PUT")
    await p.expectInStep()
  })

  it("is clean after the acknowledge and only asks for the etag", async () => {
    const p = await synced()
    expect(await p.state()).toMatchObject({ dirty: false, etag: p.cloud.etag() })
    expect(await p.sync()).toEqual({ outcome: "pushed", calls: "HEAD" })
    await p.expectInStep()
  })

  it("is still clean after a reopen, and the data encodes to the same bytes", async () => {
    const p = await synced()
    await p.restart()
    expect((await p.state()).dirty).toBe(false)
    expect((await p.sync()).calls).toBe("HEAD")
    await p.expectInStep()
  })

  it("is dirty after restoring a restore point", async () => {
    const p = await synced()
    await p.app.api.saveRestorePoint()
    await p.note("after the restore point")
    await p.sync()
    const { generation, revision } = await p.app.api.currentVersion()
    await p.app.api.restore("current", generation, revision)
    expect((await p.state()).dirty).toBe(true)
    expect((await p.sync()).calls).toBe("PUT")
    await p.expectInStep()
  })

  it.each([false, true])("is dirty after an import (replace: %s)", async (replace) => {
    const p = await synced()
    const file = JSON.stringify({ version: 2, exercises: [], workouts: [], gyms: [], day_notes: [{ date: "2026-06-01", text: "imported" }] })
    await p.app.api.importFile("json", file, replace)
    expect((await p.state()).dirty).toBe(true)
    expect((await p.sync()).calls).toBe("PUT")
    await p.expectInStep()
  })

  it("is clean after a pull, and uploads once because the marker is gone", async () => {
    const p = await synced()
    await p.otherDevicePushes("theirs")
    expect((await p.sync()).outcome).toBe("stale")
    await p.app.service.pullAndReplace()
    expect((await p.state()).dirty).toBe(false)
    expect((await p.sync()).calls).toBe("PUT")
    await p.expectInStep()
  })

  it("uploads an edit that races the HEAD", async () => {
    const p = await synced()
    p.cloud.onHead = () => p.note("during the HEAD")
    expect((await p.sync()).calls).toBe("HEAD PUT")
    await p.expectInStep()
  })
})

describe("random histories on the native engine", () => {
  it.each(Array.from({ length: 12 }, (_, i) => i + 1))(
    "success means the cloud holds the local data (seed %i)",
    async (seed) => {
      const r = random(seed)
      const p = await phone()
      await p.log(1, 1, 5)
      const trace: string[] = []
      const counts = { success: 0, skipped: 0 }
      const edit = async () => {
        const sets = (await p.local()).sets
        const kind = r.int(5)
        if (kind === 0) await p.log(1 + r.int(3), 1 + r.int(5), 1 + r.int(12))
        else if (kind === 1 && sets.length) await p.run({ op: "update_set", set_id: r.pick(sets).id, patch: { reps: 1 + r.int(12) } })
        else if (kind === 2 && sets.length) await p.run({ op: "delete_sets", ids: [r.pick(sets).id] })
        else if (kind === 3) await p.run({ op: "update_settings", patch: { weight_unit: r.pick(["kg", "lb"]) } })
        else await p.note(r.pick(["a", "b", ""]))
      }
      const steps: Record<string, () => Promise<unknown>> = {
        edit,
        restart: () => p.restart(),
        pull: () => p.app.service.pullAndReplace(),
        savePoint: () => p.app.api.saveRestorePoint(),
        restore: async () => {
          const { generation, revision } = await p.app.api.currentVersion()
          await p.app.api.restore(r.pick(["current", "bak", "undo"]), generation, revision)
        },
        other: () => p.otherDevicePushes(`other ${trace.length}`),
        lost: async () => { p.cloud.loseReply = true },
        raced: async () => { p.cloud.onHead = edit },
        noHead: async () => { p.cloud.head = r.pick(["ok", "unsupported", "offline"]) },
        sync: async () => {
          const { outcome, calls } = await p.sync()
          if (outcome !== "pushed") return
          counts.success++
          if (calls === "HEAD") counts.skipped++
          await p.expectInStep()
        },
        force: async () => {
          await p.app.service.forcePush()
          counts.success++
          await p.expectInStep()
        },
      }
      // Syncs are weighted up so skips happen between the other events.
      const names = [...Object.keys(steps), "edit", "sync", "sync", "sync", "sync", "sync"]
      for (let i = 0; i < 80; i++) {
        const name = r.pick(names)
        trace.push(name)
        try {
          await steps[name]()
        } catch (error) {
          // Refused or failed operations are part of the history; a broken
          // invariant is not.
          const expected = /reply lost|offline|Cloud snapshot changed|Restore point no longer exists/
          if (!expected.test(String((error as Error).message))) {
            throw new Error(`seed ${seed} after ${trace.join(" ")}: ${(error as Error).message}`)
          }
        }
      }
      expect(counts.success).toBeGreaterThan(5)
    },
    120_000
  )
})
