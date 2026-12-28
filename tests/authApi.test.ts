import { afterEach, describe, expect, it, vi } from "vitest"
import { ApiError, createAuthApi } from "@lift/core/authApi"

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

function harness(reply: Response, token: string | null | Promise<string | null> = "t0k") {
  const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => reply)
  vi.stubGlobal("fetch", fetchMock)
  const onUnauthorized = vi.fn()
  const api = createAuthApi({ apiBase: "https://x/api", getToken: () => token, onUnauthorized })
  return { api, fetchMock, onUnauthorized }
}

afterEach(() => vi.unstubAllGlobals())

describe("createAuthApi", () => {
  it.each([["a sync token", "t0k"], ["an async token", Promise.resolve("t0k")]])("signs requests with %s", async (_n, token) => {
    const { api, fetchMock } = harness(json({ id: 1 }), token)
    await api.updateProfile({ email: "a@b.c" })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe("https://x/api/auth/me/")
    expect(init.method).toBe("PATCH")
    expect(init.body).toBe('{"email":"a@b.c"}')
    const headers = init.headers as Headers
    expect(headers.get("Authorization")).toBe("Token t0k")
    expect(headers.get("Content-Type")).toBe("application/json")
  })

  it("sends no Authorization header without a token", async () => {
    const { api, fetchMock } = harness(json({ token: "new" }), null)
    await api.login({ username: "u", password: "p" })
    expect((fetchMock.mock.calls[0][1].headers as Headers).has("Authorization")).toBe(false)
  })

  it("returns nothing for a 204", async () => {
    const { api } = harness(new Response(null, { status: 204 }))
    await expect(api.logout()).resolves.toBeUndefined()
  })

  it.each([
    [{ detail: "Wrong password" }, "Wrong password"],
    [{ username: ["Taken"] }, "Taken"],
    [{}, "Request failed"],
  ])("takes the message from the error body", async (body, message) => {
    const { api, onUnauthorized } = harness(json(body, 400))
    const error = await api.me().catch((e) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 400, message, data: body })
    expect(onUnauthorized).not.toHaveBeenCalled()
  })

  it("does not show a gateway's HTML page to the user", async () => {
    const { api } = harness(new Response("<html>", { status: 502 }))
    await expect(api.me()).rejects.toThrow("The server had a problem (502). Try again.")
  })

  it("reports the path of a 401, then throws", async () => {
    const { api, onUnauthorized } = harness(json({ detail: "No" }, 401))
    await expect(api.logout()).rejects.toThrow("No")
    expect(onUnauthorized).toHaveBeenCalledWith("/auth/logout/")
  })
})
