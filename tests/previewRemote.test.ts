import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { CloudflareTransport, autoSync, configureSyncClock } from "@lift/core"
import * as syncModule from "@lift/core/sync"
import { serialize } from "@lift/core/store/blob"
import * as M from "@lift/core/store/mutations"
import { blankSnapshot, workout } from "./helpers/build"
import { installFakeCloud } from "./helpers/cloud"
import { installMemoryStorage, resetStore } from "./helpers/store"

// Looking at the cloud copy (the conflict dialog and the restore screens show
// its date and counts) must not count as syncing with it. previewRemote used to
// adopt the cloud's etag, so the next "Sync now" sent a matching If-Match, the
// server accepted it, and the cloud copy from the other device was overwritten
// without a prompt. Taking the cloud copy (applyRemoteBytes) is what adopts it.

let cloud: ReturnType<typeof installFakeCloud>
let transport: CloudflareTransport

beforeEach(() => {
  installMemoryStorage()
  resetStore()
  configureSyncClock(null)
  autoSync._resetAutoSyncState()
  cloud = installFakeCloud()
  transport = new CloudflareTransport({
    apiBase: "http://localhost:8787/api",
    getToken: () => "secret-token",
  })
  syncModule.configureSync(transport)
})

afterEach(() => {
  cloud.restore()
  syncModule.configureSync(null)
})

/** Another device pushed a newer copy with this many workouts. */
async function otherDevicePushes(workouts: number) {
  const snap = blankSnapshot()
  snap.workouts = Array.from({ length: workouts }, (_, i) =>
    workout(900 + i, `2026-04-${String(i + 1).padStart(2, "0")}`)
  )
  cloud.put(await serialize(snap))
}

describe("previewRemote", () => {
  it("does not let the next Sync now overwrite a newer cloud copy", async () => {
    M.createWorkout("2026-05-01")
    expect((await autoSync.syncNow()).kind).toBe("pushed")
    await otherDevicePushes(3)
    const otherDevices = cloud.current!.etag

    expect((await autoSync.syncNow()).kind).toBe("stale")
    // The conflict dialog reads the cloud copy to show what is in it...
    const preview = await autoSync.previewRemote()
    expect(preview?.workoutCount).toBe(3)
    // ...the user picks Later, then presses Sync now again: still refused.
    expect((await autoSync.syncNow()).kind).toBe("stale")
    expect(cloud.current!.etag).toBe(otherDevices)
  })

  it("leaves the device's etag as it was", async () => {
    M.createWorkout("2026-05-02")
    await autoSync.syncNow()
    const mine = transport.getEtag()
    await otherDevicePushes(1)
    await autoSync.previewRemote()
    expect(transport.getEtag()).toBe(mine)
  })

  it("adopts the previewed etag once the cloud copy is taken", async () => {
    M.createWorkout("2026-05-03")
    await autoSync.syncNow()
    await otherDevicePushes(2)
    const preview = await autoSync.previewRemote()
    await autoSync.applyRemoteBytes(preview!.bytes)
    expect(transport.getEtag()).toBe(cloud.current!.etag)
    // Local now is the cloud copy, so the next push goes through.
    M.createWorkout("2026-05-20")
    expect((await autoSync.syncNow()).kind).toBe("pushed")
  })

  it("keeps an empty cloud empty for the etag too", async () => {
    expect(await autoSync.previewRemote()).toBeNull()
    expect(transport.getEtag()).toBeNull()
  })
})
