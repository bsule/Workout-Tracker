/**
 * Random histories on the web store: edits, restarts, pulls, restores, another
 * device pushing, lost replies, HEAD failures. Whenever a sync reports
 * success, the cloud copy decodes to the local data. The native engine gets
 * the same check in scripts/engine/sync-native.test.ts.
 */
import { describe, expect, it } from "vitest"
import { autoSync, CloudflareTransport, configureSyncClock, sync as syncModule } from "@lift/core"
import { parse, serialize } from "@lift/core/store/blob"
import {
  addExerciseToWorkout,
  addSet,
  createWorkout,
  deleteSet,
  setDayNote,
  updateSet,
  updateSettings,
} from "@lift/core/store/mutations"
import { configure, flushNow, hydrate, replaceSnapshotFromBytes, setStorageFactory, unload } from "@lift/core/store/persist"
import { getState } from "@lift/core/store/store"
import { memoryStorage } from "./helpers/store"
import { random, workerCloud } from "./helpers/workerCloud"

const disks = new Map<string, ReturnType<typeof memoryStorage>>()
setStorageFactory((path) => disks.get(path) ?? disks.set(path, memoryStorage()).get(path)!)

const decoded = async (bytes: Uint8Array) => ({ ...(await parse(bytes)).snapshot, exported_at: "" })

describe("random web histories", () => {
  it.each(Array.from({ length: 40 }, (_, i) => i + 1))(
    "success means the cloud holds the local data (seed %i)",
    async (seed) => {
      const r = random(seed)
      const cloud = workerCloud()
      globalThis.fetch = cloud.fetch
      let clockValue: string | null = null
      let deviceEtag: string | null = null
      const restorePoints: Uint8Array[] = []

      /** What a page load does. */
      async function open() {
        autoSync._resetAutoSyncState()
        configureSyncClock({
          async get() { return clockValue },
          async set(v) { clockValue = v },
          async clear() { clockValue = null },
        })
        const t = new CloudflareTransport({
          apiBase: "https://x.test/api",
          getToken: () => "token",
          onEtagChange: (e) => { deviceEtag = e },
          getDeviceId: () => "device-web-01",
        })
        t.setEtag(deviceEtag)
        syncModule.configureSync(t)
        configure(`accounts/random-${seed}`)
        await hydrate()
      }

      const log = () => {
        const w = createWorkout(`2026-08-0${1 + r.int(5)}`).row
        addSet(addExerciseToWorkout(w.id, 1 + r.int(3)).id, { weight: 100, reps: 1 + r.int(12) })
      }
      const edit = () => {
        const { sets } = getState().snapshot
        const kind = r.int(5)
        if (kind === 0) log()
        else if (kind === 1 && sets.length) updateSet(r.pick(sets).id, { reps: 1 + r.int(12) })
        else if (kind === 2 && sets.length) deleteSet(r.pick(sets).id)
        else if (kind === 3) updateSettings({ weight_unit: r.pick(["kg", "lb"]) })
        else setDayNote("2026-08-01", r.pick(["a", "b", ""]))
      }
      const expectInStep = async () => {
        expect(await decoded(cloud.bytes()!)).toEqual(await decoded(await serialize(getState().snapshot)))
      }

      await unload().catch(() => {})
      await open()
      log()

      let successes = 0
      const trace: string[] = []
      const steps: Record<string, () => unknown> = {
        edit,
        save: () => flushNow(),
        restart: async () => { await unload(); await open() },
        pull: () => autoSync.pullAndReplace(),
        savePoint: async () => { restorePoints.push(await serialize(getState().snapshot)) },
        restore: () => (restorePoints.length ? replaceSnapshotFromBytes(r.pick(restorePoints)) : undefined),
        other: async () => {
          const theirs = await serialize({ ...getState().snapshot, day_notes: [{ date: "2026-07-01", text: `other ${trace.length}` }] })
          const etag = cloud.etag()
          await cloud.fetch("https://x.test/api/sync/snapshot?device=device-other-1", {
            method: "PUT",
            headers: etag ? { "If-Match": `"${etag}"` } : { "If-None-Match": "*" },
            body: theirs.slice().buffer as ArrayBuffer,
          })
        },
        lost: () => { cloud.loseReply = true },
        raced: () => { cloud.onHead = edit },
        head: () => { cloud.head = r.pick(["ok", "unsupported", "offline"] as const) },
        sync: async () => {
          if ((await autoSync.syncNow()).kind !== "pushed") return
          successes++
          await expectInStep()
        },
        force: async () => {
          await autoSync.forcePush()
          successes++
          await expectInStep()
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
          if (!/reply lost|offline/.test(String((error as Error).message))) {
            throw new Error(`seed ${seed} after ${trace.join(" ")}: ${(error as Error).message}`)
          }
        }
      }
      expect(successes).toBeGreaterThan(5)
    }
  )
})
