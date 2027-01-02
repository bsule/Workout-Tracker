/** The watch targets share Swift files by link, and state by JSON shape. */
import { readFileSync, readlinkSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { signedOutState } from "../mobile/src/watch/state"

const read = (path: string) => readFileSync(new URL(`../mobile/targets/${path}`, import.meta.url), "utf8")

describe("watch targets", () => {
  it("shared Swift files are links, so there is one copy of each", () => {
    const link = (path: string) => readlinkSync(new URL(`../mobile/targets/${path}`, import.meta.url))
    expect(link("watch-widget/WatchShared.swift")).toBe("../watch/WatchShared.swift")
    expect(link("watch-widget/LiftMark.swift")).toBe("../rest-timer/LiftMark.swift")
    expect(link("watch/LiftMark.swift")).toBe("../rest-timer/LiftMark.swift")
  })

  it("PhoneState.swift reads every top-level field the phone sends, and no other", () => {
    const fields = /\n  var version: Int\n([\s\S]*?)\n}/.exec(read("watch/PhoneState.swift"))![1]
    const names = ["version", ...[...fields.matchAll(/^  var (\w+):/gm)].map((m) => m[1])]
    expect(names.sort()).toEqual(Object.keys(signedOutState("dark")).sort())
  })
})
