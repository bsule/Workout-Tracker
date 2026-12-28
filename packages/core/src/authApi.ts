/**
 * The /auth client both apps share. Each app keeps its own token and cached
 * user storage and makes one instance.
 */
import type { AuthResponse, User } from "./types"

export class ApiError extends Error {
  status: number
  data: unknown
  constructor(status: number, message: string, data: unknown) {
    super(message)
    this.status = status
    this.data = data
  }
}

function extractErrorMessage(body: Record<string, unknown>): string {
  if (typeof body.detail === "string") return body.detail
  for (const value of Object.values(body)) {
    if (Array.isArray(value) && typeof value[0] === "string") return value[0]
    if (typeof value === "string") return value
  }
  return "Request failed"
}

export interface AuthApiOptions {
  apiBase: string
  getToken(): string | null | Promise<string | null>
  /** Runs on a 401, before the call throws. */
  onUnauthorized?(path: string): void
}

export function createAuthApi({ apiBase, getToken, onUnauthorized }: AuthApiOptions) {
  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = await getToken()
    const headers = new Headers(init.headers)
    if (init.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json")
    }
    if (token) headers.set("Authorization", `Token ${token}`)

    const res = await fetch(`${apiBase}${path}`, { ...init, headers })

    if (res.status === 204) return undefined as T

    const contentType = res.headers.get("content-type") ?? ""
    const body: unknown = contentType.includes("application/json")
      ? await res.json()
      : await res.text()

    if (res.status === 401) onUnauthorized?.(path)

    if (!res.ok) {
      const message =
        typeof body === "object" && body
          ? extractErrorMessage(body as Record<string, unknown>)
          : // Not from our API (a gateway's HTML page), so not for the user.
            `The server had a problem (${res.status}). Try again.`
      throw new ApiError(res.status, message, body)
    }
    return body as T
  }

  return {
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
}
