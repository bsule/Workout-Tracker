/** The watch targets share code by copy, and state by JSON shape. */
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { signedOutState } from "../mobile/src/watch/state"

const read = (path: string) => readFileSync(new URL(`../mobile/targets/${path}`, import.meta.url), "utf8")

describe("watch targets", () => {
  it("WatchShared.swift is the same file in both targets", () => {
    expect(read("watch-widget/WatchShared.swift")).toBe(read("watch/WatchShared.swift"))
  })

  it("PhoneState.swift reads every top-level field the phone sends, and no other", () => {
    const fields = /\n  var version: Int\n([\s\S]*?)\n}/.exec(read("watch/PhoneState.swift"))![1]
    const names = ["version", ...[...fields.matchAll(/^  var (\w+):/gm)].map((m) => m[1])]
    expect(names.sort()).toEqual(Object.keys(signedOutState("dark")).sort())
  })
})
