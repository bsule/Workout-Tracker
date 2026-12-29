import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { resumeRetryScript } from "../frontend/lib/resumeRetry"

type Reply = () => Promise<Response>

/** Runs the script on a page whose requests get `replies` in turn. */
function page(replies: Reply[]) {
  let sent = 0
  const listeners = new Set<() => void>()
  const win: Record<string, unknown> = {
    addEventListener: (_: string, f: () => void) => listeners.add(f),
    removeEventListener: (_: string, f: () => void) => listeners.delete(f),
  }
  const send = () => { win.__NEXT_CLIENT_RESUME = replies[sent++]() }
  const doc = {
    scripts: [{ text: "other()" }, { text: "__NEXT_CLIENT_RESUME=fetch(location.pathname)", nonce: "" }],
    createElement: () => ({ text: "", remove() {} }),
    head: { appendChild: (s: { text: string }) => { expect(s.text).toBe(doc.scripts[1].text); send(); return s } },
  }
  if (replies.length) send()
  new Function("window", "document", resumeRetryScript)(win, doc)
  return {
    result: win.__NEXT_CLIENT_RESUME as Promise<Response> | undefined,
    sent: () => sent,
    online: () => [...listeners].forEach((f) => f()),
    listeners,
  }
}
const ok: Reply = async () => new Response("payload")
const dropped: Reply = async () => { throw new TypeError("Failed to fetch") }
const cutOff: Reply = async () =>
  new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(3)); c.error(new TypeError("cut")) } }))

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe("first-load request retry", () => {
  it("passes a good reply through, unread, with one request", async () => {
    const p = page([ok])
    expect(await (await p.result!).text()).toBe("payload")
    expect(p.sent()).toBe(1)
  })

  it.each([["dropped", dropped], ["cut off", cutOff], ["a server error", async () => new Response("", { status: 503 })]])(
    "tries again when the reply is %s", async (_, bad) => {
      const p = page([bad as Reply, bad as Reply, ok])
      await vi.advanceTimersByTimeAsync(2000)
      expect(await (await p.result!).text()).toBe("payload")
      expect(p.sent()).toBe(3)
      expect(p.listeners.size).toBe(0)
    })

  it("does not repeat a not-found page", async () => {
    const p = page([async () => new Response("gone", { status: 404 })])
    expect((await p.result!).status).toBe(404)
    expect(p.sent()).toBe(1)
  })

  it("tries at once when the connection returns", async () => {
    const p = page([dropped, ok])
    await vi.advanceTimersByTimeAsync(10)
    p.online()
    await vi.advanceTimersByTimeAsync(0)
    expect((await p.result!).status).toBe(200)
    await vi.advanceTimersByTimeAsync(20000)
    expect(p.sent()).toBe(2)
  })

  it("leaves pages without the request alone", () => {
    expect(page([]).result).toBeUndefined()
  })

  it("matches the installed Next", () => {
    const next = createRequire(new URL("../frontend/package.json", import.meta.url))
    const read = (f: string) => readFileSync(next.resolve(`next/dist/${f}`), "utf8")
    expect(read("server/stream-utils/node-web-streams-helper.js")).toContain(">__NEXT_CLIENT_RESUME=fetch(")
    expect(read("client/app-index.js")).toContain("window.__NEXT_CLIENT_RESUME")
  })
})
