"use client"

import { useMemo, useState } from "react"
import { FileText } from "lucide-react"
import { BackLink } from "@/components/layout/BackLink"
import { ExerciseTabs, type ExerciseTab } from "@/components/workouts/ExerciseTabs"
import { queryAt } from "@/lib/store/queryAt"
import { setExerciseNote, useStore } from "@/lib/store"
import { getExerciseHistoryQ, getWorkoutByDateQ } from "@lift/core/store/queries"
import { ActionMenu } from "@/components/ui/ActionMenu"
import { NoteSheet } from "@/components/ui/NoteSheet"
import { CategoryDot } from "@/components/exercises/CategoryBadge"
import { useCategoryStyles } from "@/components/categories/CategoryStylesProvider"
import {
  useSettings,
  useShowLastTime,
  useWeightUnit,
} from "@/components/settings/SettingsProvider"
import { NotePreview } from "@/components/workouts/NotePreview"
import { SetLogger } from "@/components/workouts/SetLogger"
import { LastTimePanel } from "@/components/workouts/LastTimePanel"
import { ExerciseChart } from "@/components/workouts/ExerciseChart"
import { ExerciseHistory } from "@/components/workouts/ExerciseHistory"
import { ExerciseSummary } from "@/components/workouts/ExerciseSummary"
import { ExerciseSettingsPanel } from "@/components/workouts/ExerciseSettingsPanel"
import { historyDaysThrough, isCardioCategory, latestOtherSetIso } from "@lift/core/setLogger"
import { cn } from "@/lib/utils"
import type { Exercise, WorkoutSet } from "@/types"

/**
 * The set logger screen: header, sub-tabs and their panels. Shared by the
 * real route (an existing workout exercise row) and the pending route, where
 * `weId` is null until the first saved set creates the workout and the row.
 */
export function ExerciseLoggerView({
  workoutDate,
  isPlanned,
  exercise,
  weId,
  sets,
  note,
  createTarget,
  onCreated,
  onExerciseDeleted,
}: {
  workoutDate: string
  isPlanned: boolean
  exercise: Exercise
  weId: number | null
  sets: WorkoutSet[]
  /** The exercise note for this day ("" when none, or before the row exists). */
  note: string
  createTarget?: () => number
  onCreated?: (weId: number) => void
  onExerciseDeleted: () => void
}) {
  const unit = useWeightUnit()
  const showLastTime = useShowLastTime()
  const { update: updateSettings } = useSettings()
  const { labels } = useCategoryStyles()
  const snapshot = useStore((s) => s.snapshot)
  const [tab, setTab] = useState<ExerciseTab>("track")

  const history = useMemo(
    () => queryAt(snapshot, () => getExerciseHistoryQ(exercise.id)),
    [exercise.id, snapshot]
  )
  // Found by date, so on the pending route the other exercises of that day's
  // workout still anchor set 1's rest and the ticker.
  const prevWorkoutLastSetIso = useMemo(() => {
    const w = queryAt(snapshot, () => getWorkoutByDateQ(workoutDate))
    return w ? latestOtherSetIso(w.exercises, weId) : null
  }, [workoutDate, weId, snapshot])

  const isCardio = isCardioCategory(exercise.category)
  const historyCount = historyDaysThrough(history, workoutDate)

  // The exercise note needs a real row to hang on. Before the first set on
  // the pending route there is none, so the menu item says why.
  const noteAvailable = weId != null
  const [exNoteOpen, setExNoteOpen] = useState(false)
  const [exNoteMode, setExNoteMode] = useState<"view" | "edit">("view")
  const [exNoteDraft, setExNoteDraft] = useState("")

  function openExerciseNote() {
    setExNoteDraft(note)
    // Read first, edit on demand; an empty note opens straight at the input.
    setExNoteMode(note.trim() ? "view" : "edit")
    setExNoteOpen(true)
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-6 sm:py-10">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <BackLink href={`/workouts/date/${workoutDate}`} label="Workout" />
          <ActionMenu
            items={[
              {
                label: note.trim() ? "Edit exercise note" : "Add exercise note",
                subtitle: noteAvailable ? undefined : "Log a set first",
                disabled: !noteAvailable,
                onSelect: openExerciseNote,
              },
              {
                label: showLastTime ? "Hide Last time card" : "Show Last time card",
                onSelect: () => void updateSettings({ show_last_time: !showLastTime }),
              },
            ]}
          />
        </div>
        <div className="flex items-start gap-3">
          <CategoryDot category={exercise.category} size="md" />
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-bold tracking-tight">{exercise.name}</h1>
            <p className="text-xs uppercase tracking-[0.12em] text-muted-foreground">
              {labels[exercise.category] ?? exercise.category}
            </p>
            {/* Only when there is something to read. Writing the first one
                is the menu's job. */}
            {note.trim() && (
              <button
                type="button"
                onClick={openExerciseNote}
                className="-mx-1 mt-1 flex w-full min-w-0 items-start gap-1.5 rounded px-1 pt-0.5 text-left hover:bg-foreground/5"
                aria-label="Exercise note"
              >
                <FileText className="mt-1 size-3 shrink-0 text-muted-foreground" />
                <NotePreview note={note} className="text-sm text-foreground" />
              </button>
            )}
          </div>
        </div>
      </div>

      <ExerciseTabs active={tab} onChange={setTab} priorCount={historyCount} logger />

      {/* Kept mounted on the other tabs, so the form keeps what was typed. */}
      <div className={cn(tab !== "track" && "hidden")}>
        <SetLogger
          exerciseId={exercise.kind === "weight_reps" ? exercise.id : undefined}
          workoutExerciseId={weId}
          sets={sets}
          isCardio={isCardio}
          isPlanned={isPlanned}
          workoutDate={workoutDate}
          history={history}
          prevWorkoutLastSetIso={prevWorkoutLastSetIso}
          createTarget={createTarget}
          onCreated={onCreated}
          renderBelow={(nextPosition) =>
            showLastTime ? (
              <LastTimePanel
                days={history}
                currentDate={workoutDate}
                nextPosition={nextPosition}
                isWeightReps={exercise.kind === "weight_reps"}
                isCardio={isCardio}
                unit={unit}
                onShowMore={() => setTab("summary")}
              />
            ) : null
          }
        />
      </div>

      {tab === "chart" && <ExerciseChart history={history} isCardio={isCardio} />}

      {tab === "summary" && <ExerciseSummary history={history} excludeDate={workoutDate} isCardio={isCardio} />}

      {tab === "history" && <ExerciseHistory history={history} currentDate={workoutDate} isCardio={isCardio} />}

      {tab === "settings" && (
        <ExerciseSettingsPanel exercise={exercise} onDeleted={onExerciseDeleted} />
      )}

      <NoteSheet
        open={exNoteOpen}
        mode={exNoteMode}
        title="Exercise note"
        placeholder="How this exercise went today"
        original={note}
        draft={exNoteDraft}
        onChangeDraft={setExNoteDraft}
        onEdit={() => setExNoteMode("edit")}
        onClose={() => setExNoteOpen(false)}
        onSave={() => {
          if (weId != null) setExerciseNote(weId, exNoteDraft)
        }}
      />
    </div>
  )
}

export function ExerciseNotFound({ href }: { href: string }) {
  return (
    <div className="mx-auto max-w-2xl space-y-3 px-4 py-6 sm:py-10">
      <BackLink href={href} label="Workout" />
      <p className="text-sm text-muted-foreground">Exercise not found.</p>
    </div>
  )
}
