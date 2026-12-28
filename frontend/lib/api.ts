/**
 * Network API surface — auth and profile only.
 *
 * The app is local-first: workouts, exercises, sets, settings, gyms, imports,
 * and exports all live in IndexedDB (see `lib/store/`). The Cloudflare Worker
 * (see `cloudflare/`) handles auth here; bulk snapshot sync goes through the
 * `@lift/core` sync module, not these RPC-style endpoints.
 */

import { ApiError, createAuthApi } from "@lift/core/authApi"
import type { User } from "@/types"

export const API_BASE =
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

export { ApiError }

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

export const api = createAuthApi({ apiBase: API_BASE, getToken, onUnauthorized: handleUnauthorized })
