"use client"

import { use, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { BackLink } from "@/components/layout/BackLink"
import { useRequireUser } from "@/components/auth/AuthProvider"
import { CategoryDot } from "@/components/exercises/CategoryBadge"
import { FullPageLoader, LoadingBlock } from "@/components/ui/Spinner"
import { Button } from "@/components/ui/button"
import { ExerciseChart } from "@/components/workouts/ExerciseChart"
import { ExerciseHistory } from "@/components/workouts/ExerciseHistory"
import { ExerciseSettingsPanel } from "@/components/workouts/ExerciseSettingsPanel"
import { ExerciseSummary } from "@/components/workouts/ExerciseSummary"
import { ExerciseTabs } from "@/components/workouts/ExerciseTabs"
import { useHydrated, useStore } from "@/lib/store"
import { queryAt } from "@/lib/store/queryAt"
import { getExerciseHistoryQ, listExercisesQ } from "@/lib/store/queries"
import { useCategoryStyles } from "@/components/categories/CategoryStylesProvider"
import { pendingLoggerHref } from "@/lib/loggerHref"
import { todayString } from "@lift/core/dates"
import { formatRelative } from "@lift/core/format"
import { isCardioCategory } from "@lift/core/setLogger"
import type { Category, Exercise, ExerciseHistoryDay } from "@/types"

type Tab = "chart" | "summary" | "history" | "settings"

export default function ExerciseDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = use(params)
  const exerciseId = Number(id)
  const router = useRouter()
  const { user, loading } = useRequireUser()
  const hydrated = useHydrated()
  const [tab, setTab] = useState<Tab>("history")

  const snapshot = useStore((s) => s.snapshot)
  const exercise: Exercise | null = useMemo(() => {
    if (!hydrated || !Number.isFinite(exerciseId)) return null
    return queryAt(snapshot, () =>
      listExercisesQ({ sort: "name" }).find((e) => e.id === exerciseId) ?? null
    )
  }, [hydrated, exerciseId, snapshot])

  const history: ExerciseHistoryDay[] | null = useMemo(() => {
    if (!hydrated || !Number.isFinite(exerciseId)) return null
    return queryAt(snapshot, () => getExerciseHistoryQ(exerciseId))
  }, [hydrated, exerciseId, snapshot])

  // Mobile's "Log a set": open the logger for today without creating
  // anything; the workout and its exercise row appear with the first set.
  function logToday() {
    if (!exercise) return
    router.replace(pendingLoggerHref(todayString(), exercise.id))
  }

  if (loading || !user) {
    return <FullPageLoader />
  }

  const allHistory = history ?? []
  // Only days that have happened: a workout dated in the future can carry
  // logged sets. Same cut as the History tab.
  const today = todayString()
  const pastHistory = allHistory.filter((d) => d.date <= today)
  const lastDate = pastHistory[0]?.date ?? null

  return (
    <div className="mx-auto max-w-2xl px-4 py-6 sm:py-10 space-y-6">
      <div className="space-y-3">
        <BackLink href="/exercises" label="Exercises" />

        {exercise ? (
          <div className="space-y-1.5">
            <h1 className="text-2xl font-extrabold tracking-tight">
              {exercise.name}
            </h1>
            <CategoryLabel category={exercise.category} />
          </div>
        ) : (
          <h1 className="text-xl font-bold tracking-tight">Exercise</h1>
        )}

        {exercise && tab === "history" && (
          <>
            <div className="flex gap-3">
              <Stat label="Workouts" value={String(pastHistory.length)} />
              <Stat
                label="Last"
                value={lastDate ? formatRelative(lastDate) : "-"}
              />
            </div>
            <Button onClick={logToday} className="w-full" size="lg">
              Log a set
            </Button>
          </>
        )}
      </div>

      {!hydrated && <LoadingBlock />}
      {hydrated && !exercise && (
        <p className="text-sm text-destructive">Exercise not found.</p>
      )}

      {exercise && (
        <>
          <ExerciseTabs active={tab} onChange={setTab} priorCount={pastHistory.length} />

          {tab === "chart" &&
            (history === null ? (
              <LoadingBlock />
            ) : (
              <ExerciseChart history={history} isCardio={isCardioCategory(exercise.category)} />
            ))}

          {tab === "summary" &&
            (history === null ? (
              <LoadingBlock />
            ) : (
              <ExerciseSummary history={allHistory} isCardio={isCardioCategory(exercise.category)} />
            ))}

          {tab === "history" &&
            (history === null ? (
              <LoadingBlock />
            ) : (
              <ExerciseHistory history={allHistory} currentDate={today} isCardio={isCardioCategory(exercise.category)} />
            ))}

          {tab === "settings" && (
            <ExerciseSettingsPanel
              exercise={exercise}
              onDeleted={() => router.replace("/exercises")}
              awaitDelete
              confirmDelete={{
                title: `Delete "${exercise.name}"?`,
                message:
                  (exercise.workouts_count ?? 0) > 0
                    ? `Past workouts that logged "${exercise.name}" will keep their history, but it will be removed from your exercise list.`
                    : `"${exercise.name}" will be permanently removed.`,
                destructive: true,
                confirmLabel: "Delete Exercise",
              }}
            />
          )}
        </>
      )}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex-1 space-y-1 rounded-xl bg-card p-4">
      <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
        {label}
      </div>
      <div className="text-lg font-bold">{value}</div>
    </div>
  )
}

/** Mobile's CategoryBadge: the category's dot and its name. */
function CategoryLabel({ category }: { category: Category }) {
  const { labels } = useCategoryStyles()
  return (
    <div className="flex items-center gap-1.5">
      <CategoryDot category={category} size="sm" />
      <span className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
        {labels[category] ?? category}
      </span>
    </div>
  )
}
