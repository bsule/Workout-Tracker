"use client"

import {
  Activity,
  History as HistoryIcon,
  ListPlus,
  ScrollText,
  Settings as SettingsIcon,
} from "lucide-react"
import { cn } from "@/lib/utils"

export type ExerciseTab = "track" | "chart" | "summary" | "history" | "settings"

/** The sub-tabs of an exercise. `logger` adds the Workout tab and stacks icon
 *  over label on phones, so five fit. */
export function ExerciseTabs<T extends ExerciseTab>({
  active,
  onChange,
  priorCount,
  logger = false,
}: {
  active: T
  onChange: (t: T) => void
  priorCount: number
  logger?: boolean
}) {
  const items: { id: ExerciseTab; label: string; icon: React.ReactNode; badge?: string }[] = [
    {
      id: "history",
      label: "History",
      icon: <HistoryIcon className="size-4" />,
      badge: priorCount > 0 ? String(priorCount) : undefined,
    },
    { id: "chart", label: "Graph", icon: <Activity className="size-4" /> },
    { id: "summary", label: "Summary", icon: <ScrollText className="size-4" /> },
    { id: "settings", label: "Settings", icon: <SettingsIcon className="size-4" /> },
  ]
  if (logger) items.unshift({ id: "track", label: "Workout", icon: <ListPlus className="size-4" /> })
  return (
    <div
      className={cn(
        "grid gap-1 rounded-xl border border-foreground/10 bg-foreground/[.02] p-1",
        logger ? "grid-cols-5" : "grid-cols-4"
      )}
    >
      {items.map((it) => {
        const isActive = active === it.id
        return (
          <button
            key={it.id}
            type="button"
            onClick={() => onChange(it.id as T)}
            className={cn(
              logger
                ? "relative inline-flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1.5 text-[11px] font-medium transition-colors sm:flex-row sm:gap-1.5 sm:px-2 sm:py-2 sm:text-sm"
                : "inline-flex min-w-0 items-center justify-center gap-1 rounded-lg px-1.5 py-2 text-xs font-medium transition-colors sm:gap-1.5 sm:text-sm",
              isActive
                ? "bg-foreground/10 text-foreground shadow-[0_1px_0_0_rgba(255,255,255,0.04)_inset]"
                : "text-muted-foreground hover:bg-foreground/[.04] hover:text-foreground"
            )}
          >
            {it.icon}
            <span className={logger ? "max-w-full truncate" : undefined}>{it.label}</span>
            {it.badge && (
              <span
                className={cn(
                  logger
                    ? "absolute right-1 top-1 rounded-full px-1.5 text-[10px] font-semibold tabular-nums sm:static sm:ml-1"
                    : "ml-1 rounded-full px-1.5 py-0 text-[10px] font-semibold tabular-nums",
                  isActive ? "bg-primary/20 text-primary" : "bg-foreground/10 text-foreground/70"
                )}
              >
                {it.badge}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
