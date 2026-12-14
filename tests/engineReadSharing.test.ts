/**
 * Read sharing in the engine query cache (packages/engine-client/src/index.ts).
 *
 * A second subscriber or prefetch used to start its own read and throw away
 * the one in flight, and a read could start ahead of a command already queued
 * and be thrown away when that command landed. Screens that share a query
 * (the day header and the day page, the calendar and its day detail) and the
 * set logger's two "prepare the day below" calls paid for each of those.
 */
import { describe, expect, it } from "vitest"
import { EngineClient, type EngineTransport, type QueryReply } from "../packages/engine-client/src/index"

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

function engine() {
  let revision = 1
  const reads: { kind: string; revision: number }[] = []
  const heldReads: Array<() => void> = []
  const heldCommands: Array<() => void> = []
  let holdReads = false
  let holdCommands = false
  const transport: EngineTransport = {
    query: (q: any) => {
      // The engine answers from the revision current when the read arrives.
      const reply: QueryReply<unknown> = { generation: 1, revision, data: `${q.kind}@${revision}` }
      reads.push({ kind: q.kind, revision })
      if (!holdReads) return Promise.resolve(reply)
      return new Promise((resolve) => heldReads.push(() => resolve(reply)))
    },
    execute: (id) => {
      const run = () => ({ command_id: id, generation: 1, revision: ++revision, result: null })
      if (!holdCommands) return Promise.resolve(run())
      return new Promise((resolve) => heldCommands.push(() => resolve(run())))
    },
    close: async () => {},
  }
  return {
    client: new EngineClient(transport, 1, 1),
    reads,
    holdReads(on: boolean) { holdReads = on },
    holdCommands(on: boolean) { holdCommands = on },
    releaseReads() { while (heldReads.length) heldReads.shift()!() },
    releaseCommands() { while (heldCommands.length) heldCommands.shift()!() },
  }
}

const day = { kind: "workout_by_date", date: "2026-12-01" }
const addSet = { op: "add_set", we_id: 1, input: {} }

describe("sharing a read", () => {
  it("two subscribers on one key make one read", async () => {
    const e = engine()
    const a = { n: 0 }
    const b = { n: 0 }
    e.client.subscribe("day", day, () => a.n++)
    e.client.subscribe("day", day, () => b.n++)
    await flush()
    expect(e.reads).toHaveLength(1)
    expect(a.n).toBe(1)
    expect(b.n).toBe(1)
    await e.client.close()
  })

  it("a prefetch while the key is being read joins that read", async () => {
    const e = engine()
    e.holdReads(true)
    e.client.subscribe("day", day, () => {})
    await flush()
    const prefetched = e.client.prefetch("day", day)
    await flush()
    expect(e.reads).toHaveLength(1)
    e.releaseReads()
    await prefetched
    expect(e.client.snapshot("day", day)).toMatchObject({ status: "ready", value: "workout_by_date@1" })
    await e.client.close()
  })

  it("two prefetches in a row (the set logger's two return calls) make one read", async () => {
    const e = engine()
    await Promise.all([e.client.prefetch("day", day), e.client.prefetch("day", day)])
    expect(e.reads).toHaveLength(1)
    await e.client.close()
  })
})

describe("reads and queued commands", () => {
  it("a read asked for behind a queued command runs after it", async () => {
    const e = engine()
    e.holdCommands(true)
    const command = e.client.execute("c1", addSet, "now", "today")
    const prefetched = e.client.prefetch("day", day)
    await flush()
    expect(e.reads).toHaveLength(0)
    e.releaseCommands()
    await command
    await prefetched
    expect(e.reads).toEqual([{ kind: "workout_by_date", revision: 2 }])
    expect(e.client.snapshot("day", day)).toMatchObject({ status: "ready", revision: 2 })
    await e.client.close()
  })

  it("a commit during a read starts a fresh one, and a joined prefetch ends current", async () => {
    const e = engine()
    e.holdReads(true)
    e.client.subscribe("day", day, () => {})
    await flush()
    const prefetched = e.client.prefetch("day", day)
    await e.client.execute("c1", addSet, "now", "today")
    await flush()
    e.releaseReads()
    await flush()
    e.releaseReads()
    await prefetched
    expect(e.reads.map((r) => r.revision)).toEqual([1, 2])
    expect(e.client.snapshot("day", day)).toMatchObject({ status: "ready", revision: 2 })
    await e.client.close()
  })

  it("a prefetch with no subscriber whose read a commit cancels reads again", async () => {
    const e = engine()
    e.holdReads(true)
    const prefetched = e.client.prefetch("day", day)
    await flush()
    await e.client.execute("c1", addSet, "now", "today")
    e.releaseReads()
    await flush()
    e.releaseReads()
    await prefetched
    expect(e.client.snapshot("day", day)).toMatchObject({ status: "ready", revision: 2 })
    await e.client.close()
  })

  it("commands sent back to back refresh a subscriber once", async () => {
    const e = engine()
    e.client.subscribe("day", day, () => {})
    await flush()
    expect(e.reads).toHaveLength(1)
    const sent = [
      e.client.execute("c1", addSet, "now", "today"),
      e.client.execute("c2", addSet, "now", "today"),
      e.client.execute("c3", addSet, "now", "today"),
    ]
    await Promise.all(sent)
    await flush()
    expect(e.reads.map((r) => r.revision)).toEqual([1, 4])
    expect(e.client.snapshot("day", day)).toMatchObject({ status: "ready", revision: 4 })
    await e.client.close()
  })
})
