// Binds the watch link (link.ts) to the app: the native module, the engine,
// the rest timer, and the theme and category colors the user picked.

import AsyncStorage from "@react-native-async-storage/async-storage"
import type { AccountEngineSession } from "@lift/engine-client/session"
import type { LastTime } from "@lift/engine-client/react"
import type { Exercise, UserSettings } from "@lift/core/types"
import { todayString } from "@lift/core/dates"
import {
  CATEGORY_STYLES_STORAGE_KEY,
  deriveCategoryStyles,
  parseCategoryEntriesJson,
  stateFromEntries,
} from "@lift/core/categoryStyles"
import WatchLink from "../../modules/watch-link"
import { onEngineCommit } from "../engine/mobileEngine"
import { restTimer } from "../restTimer"
import { getStoredMode, onStoredModeChange } from "../theme/themeMode"
import { createWatchLink, type WatchSession } from "./link"

const native = WatchLink

const link = native
  ? createWatchLink({
      native,
      timer: restTimer,
      theme: getStoredMode,
      categories: async () =>
        deriveCategoryStyles(
          stateFromEntries(parseCategoryEntriesJson(await AsyncStorage.getItem(CATEGORY_STYLES_STORAGE_KEY)))
        ),
      today: todayString,
      now: Date.now,
      warn: (e) => console.warn("[watch]", e instanceof Error ? e.message : e),
    })
  : null

if (native && link) {
  native.addListener("onReceive", (payload) => void link.received(payload?.alreadySaved))
  onEngineCommit(link.changed)
  restTimer.subscribeMark(link.changed)
  onStoredModeChange(link.changed)
}

function sessionFor({ accountKey, api }: AccountEngineSession): WatchSession {
  return {
    account: accountKey,
    api: {
      getWorkoutByDate: (date) => api.getWorkoutByDate(date),
      getExercise: (id) => api.query<Exercise | null>({ kind: "exercise", id }),
      startPlannedWorkout: (id) => api.startPlannedWorkout(id),
      logPlannedSet: (id, patch) => api.logPlannedSet(id, patch),
      logSet: (date, exerciseId, input) => api.logSet(date, exerciseId, input),
      listExercises: () => api.listExercises(),
      getSettings: () => api.query<UserSettings>({ kind: "settings" }),
      updateSet: (id, patch) => api.updateSet(id, patch),
      deleteSet: (id) => api.deleteSet(id),
      getLastTime: (exerciseId, date) =>
        api.query<LastTime>({ kind: "last_time", exercise_id: exerciseId, date }),
    },
  }
}

export const watchLink = {
  bind(session: AccountEngineSession | null) {
    void link?.bind(session ? sessionFor(session) : null)
  },
  /** Category names or colors were saved. */
  changed() {
    link?.changed()
  },
}
