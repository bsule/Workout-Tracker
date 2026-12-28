/**
 * The cloud preview counts on mobile. `engine-parity/describe.json` is shared
 * with crates/lift-codec/tests/describe.rs: it pins what parse() gives, and
 * which copies native leaves to parse().
 */
import { readFileSync } from "node:fs"
import { gzipSync, strToU8 } from "fflate"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { parse } from "@lift/core/store/blob"
import { mobileSync } from "../mobile/src/sync/engineSync"

const native = vi.hoisted(() => ({
  module: {} as { describeSnapshot?: (bytes: Uint8Array) => Promise<unknown> },
}))
vi.mock("expo-modules-core", () => ({ requireOptionalNativeModule: () => native.module }))
vi.mock("../mobile/src/auth/api", () => ({ API_BASE: "https://x.test/api" }))
vi.mock("../mobile/src/engine/mobileEngine", () => ({
  mobileSessions: { session: null, subscribe: () => () => {} },
}))
vi.mock("@lift/core/store/blob", async (original) => {
  const blob = await original<typeof import("@lift/core/store/blob")>()
  return { ...blob, parse: vi.fn(blob.parse) }
})

interface Case {
  name: string
  json: string
  expected: Record<string, unknown> & { error?: string; message?: string }
  native: boolean
}
const cases: Case[] = JSON.parse(
  readFileSync(new URL("./engine-parity/describe.json", import.meta.url), "utf8")
)
const gzip = (json: string) => gzipSync(strToU8(json))
const read = (bytes: Uint8Array): Promise<unknown> =>
  (mobileSync as unknown as { options: { describe(b: Uint8Array): Promise<unknown> } }).options.describe(bytes)
const valid = cases.find((c) => c.name === "schema 9")!

beforeEach(() => {
  delete native.module.describeSnapshot
  vi.mocked(parse).mockClear()
})

describe("without the native function (an older development build)", () => {
  it.each(cases)("$name", async ({ json, expected }) => {
    const result = read(gzip(json))
    if (!expected.error) return expect(await result).toEqual(expected)
    await expect(result).rejects.toMatchObject({
      name: expected.error,
      ...(expected.message ? { message: expected.message } : {}),
    })
  })
})

describe("with the native function", () => {
  it("uses its answer without parsing on the JS thread", async () => {
    // Swift leaves a nil export time out of the dictionary.
    native.module.describeSnapshot = async () => ({
      workoutCount: 1, setCount: 2, customExerciseCount: 3, gymCount: 4,
    })
    expect(await read(gzip(valid.json))).toEqual({
      exportedAt: null, workoutCount: 1, setCount: 2, customExerciseCount: 3, gymCount: 4,
    })
    expect(parse).not.toHaveBeenCalled()
  })

  it("leaves a copy it does not vouch for to parse, keeping its errors", async () => {
    native.module.describeSnapshot = async () => null
    for (const damaged of [gzip(valid.json).slice(0, 40), new Uint8Array([1, 2, 3])]) {
      const today = await parse(damaged).then(() => "", (e: Error) => e.message)
      expect(today).not.toBe("")
      await expect(read(damaged)).rejects.toThrow(today)
    }
    await expect(read(gzip('{"schema_version":10}'))).rejects.toMatchObject({
      name: "SnapshotTooNewError",
    })
  })

  it("does not parse an oversized copy after native refused it", async () => {
    native.module.describeSnapshot = async () => {
      throw new Error("Snapshot exceeds expansion limit")
    }
    await expect(read(gzip(valid.json))).rejects.toThrow("expansion limit")
    expect(parse).not.toHaveBeenCalled()
  })
})
