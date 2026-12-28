/**
 * Mobile auth: the shared client, with AsyncStorage for the token and
 * Constants for the API base URL. Network calls are limited
 * to /auth/* — workout/exercise/set/gym data is local-first via @lift/core.
 */

import AsyncStorage from "@react-native-async-storage/async-storage"
import Constants from "expo-constants"
import type { User } from "@lift/core"
import { ApiError, createAuthApi } from "@lift/core/authApi"

export const API_BASE: string =
  (Constants.expoConfig?.extra?.apiBaseUrl as string | undefined) ??
  "http://localhost:8787/api"

const TOKEN_KEY = "lift.token"

export async function getToken(): Promise<string | null> {
  return AsyncStorage.getItem(TOKEN_KEY)
}

export async function setToken(token: string | null): Promise<void> {
  if (token) await AsyncStorage.setItem(TOKEN_KEY, token)
  else await AsyncStorage.removeItem(TOKEN_KEY)
}

const USER_KEY = "lift.user"

// Cached profile (web twin: frontend/lib/api.ts). Without it an offline launch
// has no `user`, so RootNavigator shows Login despite a valid token on disk.
export async function getCachedUser(): Promise<User | null> {
  try {
    const raw = await AsyncStorage.getItem(USER_KEY)
    if (!raw) return null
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

// Best-effort: the cache is an optimization, so a failed write must never fail
// the login/logout it rides along with. Worst case is one online-only launch.
export async function setCachedUser(user: User | null): Promise<void> {
  try {
    if (user) await AsyncStorage.setItem(USER_KEY, JSON.stringify(user))
    else await AsyncStorage.removeItem(USER_KEY)
  } catch (e) {
    console.error("Failed to write cached user", e)
  }
}

export { ApiError }

export const api = createAuthApi({ apiBase: API_BASE, getToken })
