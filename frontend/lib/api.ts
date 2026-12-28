/**
 * Network API surface — auth and profile only.
 *
 * The app is local-first: workouts, exercises, sets, settings, gyms, imports,
 * and exports all live in IndexedDB (see `lib/store/`). The Cloudflare Worker
 * (see `cloudflare/`) handles auth here; bulk snapshot sync goes through the
 * `@lift/core` sync module, not these RPC-style endpoints.
 */

import type { AuthResponse, User } from "@/types"

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8787/api"

const TOKEN_KEY = "lift.token"

export function getToken(): string | null {
  if (typeof window === "undefined") return null
  return window.localStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string | null) {
  if (typeof window === "undefined") return
  if (token) window.localStorage.setItem(TOKEN_KEY, token)
  else window.localStorage.removeItem(TOKEN_KEY)
}

const USER_KEY = "lift.user"

// Cached profile. The token is the credential; this is only {id, username,
// email}, so a no-network boot can render instead of showing the login screen.
export function getCachedUser(): User | null {
  if (typeof window === "undefined") return null
  const raw = window.localStorage.getItem(USER_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<User>
    // The id keys the local store and the username finds an older one, so an
    // entry without them is worse than none: it would point the store at
    // `accounts/undefined`.
    if (typeof parsed.id !== "number" || typeof parsed.username !== "string") return null
    return parsed as User
  } catch {
    return null
  }
}

// Best-effort: the cache is an optimization, so a failed write (quota, Safari
// private mode) must never fail the login/logout it rides along with.
export function setCachedUser(user: User | null) {
  if (typeof window === "undefined") return
  try {
    if (user) window.localStorage.setItem(USER_KEY, JSON.stringify(user))
    else window.localStorage.removeItem(USER_KEY)
  } catch (e) {
    console.error("Failed to write cached user", e)
  }
}

export class ApiError extends Error {
  status: number
  data: unknown
  constructor(status: number, message: string, data: unknown) {
    super(message)
    this.status = status
    this.data = data
  }
}

/** Paths that should NOT trigger a 401 redirect — the caller (login form,
 *  AuthProvider mount probe) handles 401 itself. */
const AUTH_PATHS_NO_REDIRECT = new Set(["/auth/login/", "/auth/signup/", "/auth/me/"])

function handleUnauthorized(path: string) {
  if (typeof window === "undefined") return
  if (AUTH_PATHS_NO_REDIRECT.has(path)) return
  setToken(null)
  if (window.location.pathname === "/login") return
  window.location.replace("/login")
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken()
  const headers = new Headers(init.headers)
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json")
  }
  if (token) headers.set("Authorization", `Token ${token}`)

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers })

  if (res.status === 204) return undefined as T

  const contentType = res.headers.get("content-type") ?? ""
  const body = contentType.includes("application/json")
    ? await res.json()
    : await res.text()

  if (res.status === 401) handleUnauthorized(path)

  if (!res.ok) {
    const message =
      typeof body === "object" && body
        ? extractErrorMessage(body)
        : // Not from our API (a gateway's HTML page), so not for the user.
          `The server had a problem (${res.status}). Try again.`
    throw new ApiError(res.status, message, body)
  }
  return body as T
}

function extractErrorMessage(body: Record<string, unknown>): string {
  if (typeof body.detail === "string") return body.detail
  for (const value of Object.values(body)) {
    if (Array.isArray(value) && typeof value[0] === "string") return value[0]
    if (typeof value === "string") return value
  }
  return "Request failed"
}

export const api = {
  signup(payload: { username: string; email: string; password: string }) {
    return request<AuthResponse>("/auth/signup/", {
      method: "POST",
      body: JSON.stringify(payload),
    })
  },
  login(payload: { username: string; password: string }) {
    return request<AuthResponse>("/auth/login/", {
      method: "POST",
      body: JSON.stringify(payload),
    })
  },
  logout() {
    return request<void>("/auth/logout/", { method: "POST" })
  },
  me() {
    return request<User>("/auth/me/")
  },
  updateProfile(patch: Partial<Pick<User, "username" | "email">>) {
    return request<User>("/auth/me/", {
      method: "PATCH",
      body: JSON.stringify(patch),
    })
  },
}
