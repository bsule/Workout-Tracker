import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react"
import { AppState } from "react-native"
import { todayString } from "../dates"
import { createDayRollover, type DayRollover } from "./dayRollover"

interface ActiveDateValue {
  date: string
  setDate: (d: string) => void
  /** Today's date as of the last return to the app. A new day re-renders the
   *  screens that read this context, so "Today" labels do not go stale. */
  today: string
}

const Ctx = createContext<ActiveDateValue | null>(null)
const RolloverCtx = createContext<DayRollover | null>(null)

/**
 * Single source of truth for the date the user is currently viewing. Used by
 * DayScreen (chevron navigation), CalendarScreen (selected day sync), and
 * the global "+" tab so the picker creates / updates the right workout.
 *
 * Coming back to the app on a new day moves it to the new today (dayRollover).
 */
export function ActiveDateProvider({ children }: { children: ReactNode }) {
  // onDate only ever runs after the first render, from an event.
  const [rollover] = useState(() =>
    createDayRollover({ today: todayString, now: Date.now, onDate: (d) => setDateState(d) })
  )
  const [date, setDateState] = useState<string>(rollover.initialDate)
  const [today, setToday] = useState<string>(rollover.initialDate)
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") return
      setToday(todayString())
      void rollover.returned()
    })
    return () => sub.remove()
  }, [rollover])
  const value = useMemo(
    () => ({ date, setDate: rollover.select, today }),
    [date, rollover, today]
  )
  return (
    <RolloverCtx.Provider value={rollover}>
      <Ctx.Provider value={value}>{children}</Ctx.Provider>
    </RolloverCtx.Provider>
  )
}

export function useDayRollover(): DayRollover {
  const v = useContext(RolloverCtx)
  if (!v) throw new Error("ActiveDateProvider missing")
  return v
}

/** Keeps the active date where it is while `open`: a popup, a selection or a
 *  menu that belongs to the day on screen. */
export function useHoldDay(open: boolean) {
  const rollover = useDayRollover()
  useEffect(() => {
    if (open) return rollover.hold()
  }, [open, rollover])
}

export function useActiveDate(): string {
  return useContext(Ctx)?.date ?? todayString()
}

/** Read the date AND the setter — used by screens that own the navigation. */
export function useActiveDateAndSetter(): ActiveDateValue {
  const v = useContext(Ctx)
  if (!v) throw new Error("ActiveDateProvider missing")
  return v
}

/**
 * One-way mirror: keep the context in sync with a screen's local date state
 * (e.g. CalendarScreen's selectedDate). DayScreen now uses the context
 * directly via useActiveDateAndSetter, so it doesn't need this.
 */
export function useSyncActiveDate(date: string) {
  const v = useContext(Ctx)
  useEffect(() => {
    if (v && date && v.date !== date) v.setDate(date)
  }, [v, date])
}
