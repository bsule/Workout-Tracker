/**
 * Picking Lift's own database on the mobile import screen: files are told
 * apart by their first bytes, and engine.sqlite is read with its -wal file.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fileKind, pickedImport, type FileKind } from "../mobile/src/import/databaseFile"

const native = vi.hoisted(() => ({
  module: {} as { readDatabaseFile?: (...args: unknown[]) => Promise<unknown> },
}))
vi.mock("expo-modules-core", () => ({ requireOptionalNativeModule: () => native.module }))

const base64 = (...bytes: number[]) => Buffer.from(bytes).toString("base64")
const file = (uri: string, kind: FileKind) => ({ uri, kind })

describe("fileKind", () => {
  it("knows a database, its -wal file in both byte orders, and anything else", () => {
    expect(fileKind(Buffer.from("SQLite format 3\0").toString("base64"))).toBe("database")
    expect(fileKind(base64(0x37, 0x7f, 0x06, 0x82, 0, 0x2d))).toBe("wal")
    expect(fileKind(base64(0x37, 0x7f, 0x06, 0x83, 0, 0x2d))).toBe("wal")
    expect(fileKind(Buffer.from('{"version": 2, "').toString("base64"))).toBe("text")
    expect(fileKind(Buffer.from("SQLite format 3 ").toString("base64"))).toBe("text")
    expect(fileKind("")).toBe("extra")
    expect(fileKind(base64(0x18, 0xe2, 0x2d, 0, 0, 0))).toBe("extra")
  })
})

describe("pickedImport", () => {
  it("takes one text file, one database, or a database with its -wal in any order", () => {
    expect(pickedImport([file("a", "text")])).toEqual({ kind: "text", uri: "a" })
    expect(pickedImport([file("a", "database")])).toEqual({ kind: "database", uri: "a", walUri: null })
    expect(pickedImport([file("w", "wal"), file("a", "database")])).toEqual({
      kind: "database",
      uri: "a",
      walUri: "w",
    })
  })

  it("ignores an empty -wal file and the -shm file beside the database", () => {
    const files = [file("s", "extra"), file("a", "database"), file("w", "extra")]
    expect(pickedImport(files)).toEqual({ kind: "database", uri: "a", walUri: null })
    expect(pickedImport([file("e", "extra")])).toEqual({ kind: "text", uri: "e" })
  })

  it("refuses a -wal file alone and any other mix", () => {
    expect(() => pickedImport([file("w", "wal")])).toThrow("together with its engine.sqlite-wal")
    for (const mix of [
      [file("a", "text"), file("b", "text")],
      [file("a", "database"), file("b", "database")],
      [file("a", "database"), file("b", "text")],
      [file("a", "database"), file("w", "wal"), file("v", "wal")],
    ]) {
      expect(() => pickedImport(mix)).toThrow("Pick one file")
    }
  })
})

describe("readDatabaseFile", () => {
  beforeEach(() => {
    delete native.module.readDatabaseFile
  })

  it("passes both files on, and reads a missing last workout as null", async () => {
    const { readDatabaseFile } = await import("../mobile/modules/lift-engine")
    // Swift leaves a nil date out of the dictionary.
    native.module.readDatabaseFile = vi.fn(async () => ({ json: "{}", workoutCount: 0 }))
    expect(await readDatabaseFile("file:///a", "file:///w", "now")).toEqual({
      json: "{}",
      workoutCount: 0,
      lastWorkoutDate: null,
    })
    expect(native.module.readDatabaseFile).toHaveBeenCalledWith("file:///a", "file:///w", "now")
  })

  it("asks for an update when the installed build cannot read databases", async () => {
    const { readDatabaseFile } = await import("../mobile/modules/lift-engine")
    await expect(readDatabaseFile("file:///a", null)).rejects.toThrow("Update the app")
  })
})
