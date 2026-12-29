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
const file = (uri: string, kind: FileKind, name = uri) => ({ uri, name, kind })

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
    expect(() => pickedImport([file("w", "wal")])).toThrow("only works together with the database")
    for (const mix of [
      [file("a", "text"), file("b", "text")],
      [file("a", "database"), file("b", "text")],
      [file("a", "database"), file("w", "wal"), file("v", "wal")],
    ]) {
      expect(() => pickedImport(mix)).toThrow("Pick one file")
    }
  })
})

describe("a pick with both of Lift's databases in the folder", () => {
  const main = file("m", "database", "engine.sqlite")
  const backups = file("b", "database", "engine.sqlite.backups")

  it("asks for one at a time", () => {
    expect(() => pickedImport([main, backups])).toThrow("one at a time")
  })

  it("refuses the other database's -wal file, but not a renamed copy", () => {
    const mainWal = file("w", "wal", "engine.sqlite-wal")
    const backupsWal = file("v", "wal", "engine.sqlite.backups-wal")
    expect(pickedImport([main, mainWal])).toMatchObject({ uri: "m", walUri: "w" })
    expect(pickedImport([backups, backupsWal])).toMatchObject({ uri: "b", walUri: "v" })
    expect(() => pickedImport([main, backupsWal])).toThrow("Pick engine.sqlite-wal with engine.sqlite")
    expect(() => pickedImport([backups, mainWal])).toThrow("belongs to another file")
    expect(pickedImport([file("c", "database", "copy 2.sqlite"), mainWal])).toMatchObject({ walUri: "w" })
  })
})

describe("listBackupsFile", () => {
  it("fills in a missing time and passes null through", async () => {
    const { listBackupsFile } = await import("../mobile/modules/lift-engine")
    const module = native.module as Record<string, unknown>
    module.listBackupsFile = async () => [{ slot: "bak", workoutCount: 1, setCount: 2 }]
    expect(await listBackupsFile("file:///b", null)).toEqual([
      { slot: "bak", savedAt: null, workoutCount: 1, setCount: 2 },
    ])
    module.listBackupsFile = async () => null
    expect(await listBackupsFile("file:///b", null)).toBeNull()
    delete module.listBackupsFile
    await expect(listBackupsFile("file:///b", null)).rejects.toThrow("Update the app")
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

  it("shows the engine's message without Expo's wrapping", async () => {
    const { readDatabaseFile } = await import("../mobile/modules/lift-engine")
    native.module.readDatabaseFile = async () => {
      throw new Error("Calling the 'readDatabaseFile' function has failed\n→ Caused by: This file is not a Lift database.")
    }
    await expect(readDatabaseFile("file:///a", null)).rejects.toThrow(/^This file is not a Lift database\.$/)
  })

  it("asks for an update when the installed build cannot read databases", async () => {
    const { readDatabaseFile } = await import("../mobile/modules/lift-engine")
    await expect(readDatabaseFile("file:///a", null)).rejects.toThrow("Update the app")
  })
})
