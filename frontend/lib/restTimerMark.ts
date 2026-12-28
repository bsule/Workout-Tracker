"use client"

import { useSyncExternalStore } from "react"
import { createTimerMarkStore, type TimerMark } from "@lift/core/restTimer"

// The last manual Reset timer / Stop timer from the set logger's "since last
// set" line: the web copy of mobile's restTimer mark. In memory only, never a
// set and never in the snapshot, so a reload falls back to the last logged
// set. It applies to every exercise on that workout date (core tickerAnchor),
// and the next saved set takes over again.

const store = createTimerMarkStore()

export const getMark = store.get
export const subscribeMark = store.subscribe

/** Restart the count from now on `date`'s workout without logging a set. */
export function resetTimer(date: string) {
  store.set({ kind: "reset", atMs: Date.now(), date })
}

/** Hide the ticker on `date`'s workout until the next saved set. */
export function stopTimer(date: string) {
  store.set({ kind: "stop", atMs: Date.now(), date })
}

/** Forget any reset or stop. Call on logout, so the signed-out user's mark
 *  cannot hide or move the next account's ticker. */
export const clearMark = store.clear

export function useTimerMark(): TimerMark | null {
  return useSyncExternalStore(subscribeMark, getMark, () => null)
}
