"use client"

import { Modal } from "@/components/ui/Modal"

import {
  Check,
  FileText,
  MoreHorizontal,
  Pencil,
  Star,
  StickyNote,
  Trash2,
  X,
} from "lucide-react"
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { NumericField } from "@/components/workouts/NumericField"
import { PrIcon } from "@/components/workouts/PrIcon"
import { RestTicker } from "@/components/workouts/RestTicker"
import { useConfirm } from "@/components/ui/ConfirmDialog"
import { NoteSheet } from "@/components/ui/NoteSheet"
import { Button } from "@/components/ui/button"
import {
  localApi as api,
  batchMutations,
  deleteSets,
  logPlannedSet,
  useStore,
} from "@/lib/store"
import { predictPrFlags } from "@lift/core/store/prs"
import { cn } from "@/lib/utils"
import { defaultStep, formatWeight, toKg } from "@/lib/units"
import {
  useShowPositionPrs,
  useShowRestTime,
  useShowTimeSinceLastSet,
  useWeightUnit,
} from "@/components/settings/SettingsProvider"
import { lastSetAnchorMs, tickerAnchor } from "@lift/core/restTimer"
import {
  createdAtForRest,
  deleteSetsTitle,
  editedWeight,
  nextSetPosition,
  formatCardioTime,
  plannedSetTitle,
  restAnchorForEdit,
  restSecondsFrom,
  seedSetForm,
  setFormError,
  setPositions,
  setPrBadge,
  setRestLabels,
  setValueText,
  weightFieldValue,
} from "@lift/core/setLogger"
import { resetTimer, stopTimer, useTimerMark } from "@/lib/restTimerMark"
import type { ExerciseHistoryDay, WorkoutSet } from "@/types"

/** How long a press on a logged row must last to start selecting. */
const HOLD_MS = 250
/** A pointer that moves this far is a scroll or a drag, not a hold. */
const HOLD_SLOP_PX = 8
/** After Update or Cancel the same buttons read Save and Clear. The second
 *  click of a double click inside this window is ignored: it would log a new
 *  set, or zero the form. */
const EDIT_EXIT_GUARD_MS = 320

/** PR gold as text, like mobile's prText token (dark, then light). */
const PR_TEXT = "text-[#e0c050] [.light_&]:text-[#a16207]"

interface Props {
  /** The exercise id, used to predict PR records for the current inputs.
   *  Left out for kinds that take no PR stars. */
  exerciseId?: number
  /** The workout_exercise row, or null on the pending route before the
   *  first save has created it. */
  workoutExerciseId: number | null
  sets: WorkoutSet[]
  /** Cardio stores minutes in `weight` and a level in `reps`, unconverted. */
  isCardio: boolean
  /** The workout is planned: saves add targets instead of logged sets. */
  isPlanned: boolean
  workoutDate: string
  /** This exercise's history, newest first. Read once, to seed the form. */
  history: ExerciseHistoryDay[]
  /** Latest logged set of any other exercise in this workout. Anchors set
   *  1's rest and the ticker before this exercise has a set. */
  prevWorkoutLastSetIso: string | null
  /** Pending route only: creates the workout and exercise row and returns
   *  the row's id. Runs in the same batch as the first set. */
  createTarget?: () => number
  /** Pending route only: called after the first save created the row. */
  onCreated?: (weId: number) => void
  /** Rendered under the set list with the position the next set takes. It
   *  holds still while a set is being edited. */
  renderBelow?: (nextPosition: number) => ReactNode
}

export function SetLogger({
  exerciseId,
  workoutExerciseId,
  sets,
  isCardio,
  isPlanned,
  workoutDate,
  history,
  prevWorkoutLastSetIso,
  createTarget,
  onCreated,
  renderBelow,
}: Props) {
  const unit = useWeightUnit()
  const confirm = useConfirm()
  const showPositionPrs = useShowPositionPrs()
  const showRestTime = useShowRestTime()
  const showTimeSinceLastSet = useShowTimeSinceLastSet()
  const step = isCardio ? 1 : defaultStep(unit)

  const toDisplay = (stored: number) => weightFieldValue(stored, unit, isCardio)
  const toStored = (v: number) => (isCardio ? v : toKg(v, unit))

  // Seeded once at mount, like mobile: next target, last set, the previous
  // session's top set, then the defaults.
  const [seed] = useState(() =>
    seedSetForm({ sets, isPlanned, history, workoutDate, isCardio })
  )
  const [weight, setWeight] = useState<number>(() => toDisplay(seed.weight))
  const [reps, setReps] = useState<number>(seed.reps)
  const [error, setError] = useState<string | null>(null)

  const indexes = useStore((s) => s.indexes)
  const predicted = useMemo(() => {
    if (isCardio || isPlanned || !exerciseId || !weight || !reps || reps <= 0) return null
    try {
      const storedWeight = toStored(weight)
      return predictPrFlags(
        indexes,
        exerciseId,
        workoutExerciseId ?? 0,
        storedWeight,
        reps
      )
    } catch {
      return null
    }
  }, [indexes, exerciseId, workoutExerciseId, weight, reps, isCardio, isPlanned, toStored])

  // Edit mode: Save updates this set instead of adding one.
  const [editingSetId, setEditingSetId] = useState<number | null>(null)
  const [restSec, setRestSec] = useState(0)
  const [restAnchorIso, setRestAnchorIso] = useState<string | null>(null)
  const [originalRestSec, setOriginalRestSec] = useState(0)
  const [frozenPosition, setFrozenPosition] = useState(1)
  // A set deleted underneath the form ends the edit.
  const editingSet = sets.find((s) => s.id === editingSetId) ?? null
  const editing = editingSet != null

  const editEndedAt = useRef(0)
  const editJustEnded = () => Date.now() - editEndedAt.current < EDIT_EXIT_GUARD_MS
  const formRef = useRef<HTMLDivElement | null>(null)

  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const selected = selectedIds.filter((id) => sets.some((s) => s.id === id))
  const selectionMode = selected.length > 0

  const [activePlanned, setActivePlanned] = useState<WorkoutSet | null>(null)
  // Touch screens: the logged set whose Edit / Note / Delete popup is open.
  const [actionsSet, setActionsSet] = useState<WorkoutSet | null>(null)
  const [noteSet, setNoteSet] = useState<WorkoutSet | null>(null)
  const [noteDraft, setNoteDraft] = useState("")

  useEffect(() => {
    if (!selectionMode) return
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setSelectedIds([])
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [selectionMode])

  const mark = useTimerMark()
  const anchorMs = tickerAnchor(
    lastSetAnchorMs({ pendingAddMs: null, sets, fallbackIso: prevWorkoutLastSetIso }),
    mark,
    workoutDate
  )
  const onTimerReset = () => resetTimer(workoutDate)
  const onTimerStop = () => stopTimer(workoutDate)

  const nextPosition = nextSetPosition(sets)
  // Editing a set doesn't change what comes next, so the card holds still.
  const displayPosition = editing ? frozenPosition : nextPosition

  function startEdit(s: WorkoutSet) {
    setEditingSetId(s.id)
    setFrozenPosition(nextPosition)
    setWeight(weightFieldValue(s.weight, unit, isCardio))
    setReps(s.reps ?? 0)
    const anchor = restAnchorForEdit(sets, s.id, prevWorkoutLastSetIso)
    setRestAnchorIso(anchor)
    const computed = restSecondsFrom(anchor, s.created_at)
    setRestSec(computed)
    setOriginalRestSec(computed)
    setError(null)
  }

  function cancelEdit() {
    setEditingSetId(null)
    setRestAnchorIso(null)
    setError(null)
  }

  function save() {
    if (!editingSet && editJustEnded()) return
    setError(null)
    const invalid = setFormError(weight, reps, isCardio)
    if (invalid) {
      setError(invalid)
      return
    }
    const w = toStored(weight)
    const r = reps
    const nowIso = new Date().toISOString()
    try {
      if (editingSet) {
        // Changing the rest moves the set's time to anchor + rest.
        const restChanged = restAnchorIso != null && restSec !== originalRestSec
        const newCreatedAt =
          restChanged && restAnchorIso ? createdAtForRest(restAnchorIso, restSec) : null
        editEndedAt.current = Date.now()
        cancelEdit()
        // An untouched weight field keeps the stored weight as it is, rather
        // than the rounded display value converted back.
        const edited = editedWeight(weight, editingSet.weight, unit, isCardio)
        const weightPatch = edited === undefined ? {} : { weight: edited }
        if (editingSet.is_planned) {
          // "Not hit": logs the target with the values the user did.
          logPlannedSet(editingSet.id, { ...weightPatch, reps: r, created_at: nowIso })
        } else {
          api
            .updateSet(editingSet.id, {
              ...weightPatch,
              reps: r,
              ...(newCreatedAt ? { created_at: newCreatedAt } : {}),
            })
            .catch(() => {})
        }
        return
      }
      if (workoutExerciseId == null) {
        // Pending route: the workout and the exercise row are created with
        // the first set, in one batch, so backing out creates nothing.
        if (!createTarget) return
        const weId = batchMutations(() => {
          const id = createTarget()
          if (isPlanned) void api.addPlannedSet(id, { weight: w, reps: r })
          else void api.addSet(id, { weight: w, reps: r, created_at: nowIso })
          return id
        })
        onCreated?.(weId)
        return
      }
      if (isPlanned) {
        void api.addPlannedSet(workoutExerciseId, { weight: w, reps: r })
        return
      }
      // A queued target is logged in place rather than beside a new row.
      const queued = sets.find((s) => s.is_planned)
      if (queued) {
        logPlannedSet(queued.id, { weight: w, reps: r, created_at: nowIso })
      } else {
        void api.addSet(workoutExerciseId, { weight: w, reps: r, created_at: nowIso })
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save set")
    }
  }

  function clearOrCancel() {
    if (editing) {
      editEndedAt.current = Date.now()
      cancelEdit()
      return
    }
    if (editJustEnded()) return
    setWeight(0)
    setReps(0)
    setError(null)
  }

  function toggleSelected(id: number) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
  }

  function onHold(s: WorkoutSet) {
    if (s.is_planned) return
    if (!selected.includes(s.id)) toggleSelected(s.id)
  }

  async function confirmDeleteSelected() {
    const ids = [...selected]
    if (ids.length === 0) return
    const ok = await confirm({
      title: deleteSetsTitle(ids.length),
      message: "This can't be undone.",
      cancelLabel: "Cancel",
      confirmLabel: "Delete",
      destructive: true,
    })
    if (!ok) return
    if (editingSetId != null && ids.includes(editingSetId)) cancelEdit()
    setSelectedIds([])
    deleteSets(ids)
  }

  async function deleteOne(s: WorkoutSet) {
    const what = isCardio
      ? `${s.weight == null ? "-" : formatCardioTime(s.weight)} at Level ${s.reps ?? "-"}`
      : `${formatWeight(s.weight, unit)} ${unit} × ${s.reps ?? 0} reps`
    const ok = await confirm({
      title: "Delete this set?",
      message: `${what} will be removed.`,
      destructive: true,
      confirmLabel: "Delete",
    })
    if (!ok) return
    if (editingSetId === s.id) cancelEdit()
    void api.deleteSet(s.id)
  }

  function openNote(s: WorkoutSet) {
    setNoteSet(s)
    setNoteDraft(s.note ?? "")
  }

  function persistNote() {
    if (!noteSet) return
    api.updateSet(noteSet.id, { note: noteDraft.trim() }).catch(() => {})
  }

  // "Not hit" on a target logs it now, so it has no rest to edit.
  const restShown =
    editing && !editingSet?.is_planned && showRestTime && restAnchorIso != null
  const selectedCount = selected.length

  return (
    <div className="space-y-6">
      {selectionMode ? (
        <div className="flex items-center gap-3 rounded-2xl border border-foreground/10 bg-card/60 px-3 py-2 shadow-[0_1px_0_0_rgba(255,255,255,0.04)_inset]">
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            aria-label="Clear selection"
            className="inline-flex size-8 items-center justify-center rounded-full text-foreground transition-colors hover:bg-foreground/5"
          >
            <X className="size-5" />
          </button>
          <span className="flex-1 text-sm font-semibold">{selectedCount} selected</span>
          <button
            type="button"
            onClick={confirmDeleteSelected}
            className="inline-flex items-center gap-1.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm font-semibold text-destructive transition-colors hover:bg-destructive/20"
          >
            <Trash2 className="size-4" />
            Delete
          </button>
        </div>
      ) : (
        <div
          ref={formRef}
          className={cn(
            // Clears the sticky navbar (two rows on a phone) when an edit
            // scrolls the form into view.
            "scroll-mt-28 rounded-2xl border bg-card/60 p-5 shadow-[0_1px_0_0_rgba(255,255,255,0.04)_inset] transition-colors duration-300 sm:p-6",
            editing ? "border-foreground/80" : "border-foreground/10"
          )}
        >
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            <NumericField
              label={
                isCardio
                  ? editing ? "Time (editing)" : "Time"
                  : editing ? "Weight (editing)" : "Weight"
              }
              unit={isCardio ? "min:sec" : unit}
              value={weight}
              step={isCardio ? 1 : step}
              min={0}
              onChange={setWeight}
              allowDecimal
              clock={isCardio}
            />
            <NumericField
              label={isCardio ? "Level" : "Reps"}
              value={reps}
              step={1}
              min={0}
              onChange={setReps}
            />
            {restShown && (
              <NumericField
                label="Rest (sec)"
                value={restSec}
                step={5}
                min={0}
                onChange={setRestSec}
              />
            )}
          </div>

          {error && (
            <p className="mt-4 text-sm text-destructive" role="alert">
              {error}
            </p>
          )}

          {predicted && !editing && (predicted.isPr || (predicted.isPosPr && showPositionPrs)) && (
            <div className="mt-4 flex items-center justify-center gap-1.5 text-xs font-bold text-[#e0c050] [.light_&]:text-[#a16207]">
              <Star className="size-3.5 fill-current" />
              <span>{predicted.isPr ? "All-Time PR" : `Set ${predicted.position} PR`}</span>
            </div>
          )}

          <div className="mt-6 grid grid-cols-2 gap-3">
            <Button
              type="button"
              size="lg"
              className="h-12 bg-emerald-500 text-base font-semibold tracking-wide text-emerald-950 hover:bg-emerald-500/90"
              onClick={save}
            >
              {editing ? "Update" : "Save"}
            </Button>
            <Button
              type="button"
              size="lg"
              className="h-12 bg-primary text-base font-semibold tracking-wide text-primary-foreground hover:bg-primary/90"
              onClick={clearOrCancel}
            >
              {editing ? "Cancel" : "Clear"}
            </Button>
          </div>
        </div>
      )}

      <SetList
        sets={sets}
        isCardio={isCardio}
        prevWorkoutLastSetIso={prevWorkoutLastSetIso}
        selectedIds={selected}
        ticker={
          showTimeSinceLastSet ? (
            <RestTicker anchorMs={anchorMs} onReset={onTimerReset} onStop={onTimerStop} />
          ) : null
        }
        tickerOn={showTimeSinceLastSet && anchorMs != null}
        onHold={onHold}
        onToggle={toggleSelected}
        onPlannedTap={setActivePlanned}
        onEdit={startEdit}
        onNote={openNote}
        onDelete={deleteOne}
        onActions={setActionsSet}
      />

      {renderBelow?.(displayPosition)}

      <NoteSheet
        open={noteSet != null}
        // The row already shows the note, so there is nothing to read first.
        mode="edit"
        title="Note"
        placeholder="Add a note for this set…"
        original={noteSet?.note ?? ""}
        draft={noteDraft}
        onChangeDraft={setNoteDraft}
        onEdit={() => {}}
        onClose={() => setNoteSet(null)}
        onSave={persistNote}
      />

      <SetActionsDialog
        set={actionsSet}
        title={actionsSet ? plannedSetTitle(actionsSet, unit, isCardio) : ""}
        onClose={() => setActionsSet(null)}
        onEdit={(s) => {
          setActionsSet(null)
          startEdit(s)
          // The form can be above the screen on a phone with many sets.
          requestAnimationFrame(() =>
            formRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" })
          )
        }}
        onNote={(s) => {
          setActionsSet(null)
          openNote(s)
        }}
        onDelete={(s) => {
          setActionsSet(null)
          void deleteOne(s)
        }}
      />

      <PlannedSetDialog
        set={activePlanned}
        title={activePlanned ? plannedSetTitle(activePlanned, unit, isCardio) : ""}
        onClose={() => setActivePlanned(null)}
        onHit={(s) => {
          setActivePlanned(null)
          if (s.weight == null || s.reps == null) {
            // Nothing to log as it stands, so ask for the numbers.
            startEdit(s)
            return
          }
          logPlannedSet(s.id, {
            weight: s.weight,
            reps: s.reps,
            created_at: new Date().toISOString(),
          })
        }}
        onNotHit={(s) => {
          setActivePlanned(null)
          startEdit(s)
        }}
        onDelete={(s) => {
          setActivePlanned(null)
          if (editingSetId === s.id) cancelEdit()
          void api.deleteSet(s.id)
        }}
      />
    </div>
  )
}

function SetList({
  sets,
  isCardio,
  prevWorkoutLastSetIso,
  selectedIds,
  ticker,
  tickerOn,
  onHold,
  onToggle,
  onPlannedTap,
  onEdit,
  onNote,
  onDelete,
  onActions,
}: {
  sets: WorkoutSet[]
  isCardio: boolean
  prevWorkoutLastSetIso: string | null
  selectedIds: number[]
  ticker: ReactNode
  /** Whether the ticker line is likely on screen, for the card's corners. */
  tickerOn: boolean
  onHold: (s: WorkoutSet) => void
  onToggle: (id: number) => void
  onPlannedTap: (s: WorkoutSet) => void
  onEdit: (s: WorkoutSet) => void
  onNote: (s: WorkoutSet) => void
  onDelete: (s: WorkoutSet) => void
  /** Opens the action popup, the touch stand-in for the hover buttons. */
  onActions: (s: WorkoutSet) => void
}) {
  const showRestTime = useShowRestTime()
  const selectionMode = selectedIds.length > 0
  const empty = sets.length === 0

  const restLabels = setRestLabels(sets, prevWorkoutLastSetIso)
  const positions = setPositions(sets)

  // One tree for both states, with the ticker in the same slot, so deleting
  // the last set keeps it mounted and it collapses instead of vanishing.
  // No overflow clip on the card: the ticker's menu drops below it. The rows
  // box rounds its own corners instead.
  return (
    <div className={cn(!empty && "rounded-2xl border border-foreground/10 bg-card/40")}>
      {empty ? (
        <div className="rounded-2xl border border-dashed border-foreground/10 bg-foreground/[.01] p-10 text-center text-sm text-muted-foreground">
          No sets logged yet. Log your first set above.
        </div>
      ) : (
      <div
        className={cn(
          "divide-y divide-foreground/5 overflow-hidden rounded-t-2xl",
          !tickerOn && "rounded-b-2xl"
        )}
      >
        {sets.map((s, i) => (
          <SetRow
            key={s.id}
            index={i + 1}
            position={positions[i]}
            set={s}
            isCardio={isCardio}
            restLabel={showRestTime && !s.is_planned ? restLabels[i] : null}
            selected={selectedIds.includes(s.id)}
            selectionMode={selectionMode}
            onHold={onHold}
            onToggle={onToggle}
            onPlannedTap={onPlannedTap}
            onEdit={onEdit}
            onNote={onNote}
            onDelete={onDelete}
            onActions={onActions}
          />
        ))}
      </div>
      )}
      {ticker}
    </div>
  )
}

function SetRow({
  index,
  position,
  set: s,
  isCardio,
  restLabel,
  selected,
  selectionMode,
  onHold,
  onToggle,
  onPlannedTap,
  onEdit,
  onNote,
  onDelete,
  onActions,
}: {
  index: number
  /** The set position prs.ts counts (setPositions), for the "Set N PR" badge. */
  position: number
  set: WorkoutSet
  isCardio: boolean
  restLabel: string | null
  selected: boolean
  selectionMode: boolean
  onHold: (s: WorkoutSet) => void
  onToggle: (id: number) => void
  onPlannedTap: (s: WorkoutSet) => void
  onEdit: (s: WorkoutSet) => void
  onNote: (s: WorkoutSet) => void
  onDelete: (s: WorkoutSet) => void
  /** Opens the action popup, the touch stand-in for the hover buttons. */
  onActions: (s: WorkoutSet) => void
}) {
  const unit = useWeightUnit()
  const showPositionPrs = useShowPositionPrs()
  const planned = !!s.is_planned
  const badge = setPrBadge(s, showPositionPrs)
  const value = setValueText(s, unit, isCardio)

  // Hold to select, with mouse or touch. The click that ends a hold is
  // swallowed so it doesn't toggle the row straight back.
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const holdStart = useRef<{ x: number; y: number } | null>(null)
  const held = useRef(false)

  function clearHold() {
    if (holdTimer.current) clearTimeout(holdTimer.current)
    holdTimer.current = null
    holdStart.current = null
  }

  useEffect(() => clearHold, [])

  function onPointerDown(e: React.PointerEvent) {
    if (planned || e.button !== 0) return
    held.current = false
    clearHold()
    holdStart.current = { x: e.clientX, y: e.clientY }
    holdTimer.current = setTimeout(() => {
      holdTimer.current = null
      held.current = true
      onHold(s)
    }, HOLD_MS)
  }

  function onPointerMove(e: React.PointerEvent) {
    const start = holdStart.current
    if (!start) return
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > HOLD_SLOP_PX) clearHold()
  }

  function onClick() {
    if (held.current) {
      held.current = false
      return
    }
    if (planned) {
      onPlannedTap(s)
      return
    }
    if (selectionMode) onToggle(s.id)
  }

  const clickable = planned || selectionMode

  return (
    <div
      role={clickable ? "button" : undefined}
      tabIndex={clickable ? 0 : undefined}
      aria-pressed={selectionMode && !planned ? selected : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={clearHold}
      onPointerCancel={clearHold}
      onPointerLeave={clearHold}
      onContextMenu={(e) => {
        // A touch hold would otherwise open the browser's menu.
        if (held.current || selectionMode) e.preventDefault()
      }}
      onClick={onClick}
      onKeyDown={(e) => {
        if (!clickable || (e.key !== "Enter" && e.key !== " ")) return
        e.preventDefault()
        onClick()
      }}
      className={cn(
        "group relative flex min-h-12 select-none flex-col justify-center gap-1 px-4 py-2.5 transition-colors [-webkit-touch-callout:none]",
        clickable && "cursor-pointer",
        selected
          ? "bg-foreground/10"
          : planned
            ? "bg-foreground/[.015] hover:bg-foreground/[.03]"
            : "hover:bg-foreground/[.02]"
      )}
    >
      <div className="flex items-center gap-3">
        <span className="flex w-7 shrink-0 items-center">
          {badge && (
            <PrIcon
              isPr={!badge.historical}
              wasPr={badge.historical}
              variant={badge.kind}
              position={position}
            />
          )}
        </span>
        <span className="flex w-9 shrink-0 flex-col leading-tight">
          <span
            className={cn(
              "text-base font-bold tabular-nums",
              s.is_pr ? PR_TEXT : "text-muted-foreground"
            )}
          >
            {selected ? <Check className="size-4" aria-label="Selected" /> : index}
          </span>
          {restLabel && (
            <span className="whitespace-nowrap text-[9px] font-medium tabular-nums text-muted-foreground">
              {restLabel}
            </span>
          )}
        </span>
        <span
          className={cn(
            "flex-1 text-center text-lg font-bold tabular-nums",
            planned && "italic text-muted-foreground"
          )}
        >
          {value.amount}
          {value.unit && (
            <>
              {" "}
              <span className="text-[11px] font-normal not-italic text-muted-foreground">
                {value.unit}
              </span>
            </>
          )}
        </span>
        <span
          className={cn(
            "min-w-12 whitespace-nowrap text-right text-lg font-bold tabular-nums",
            planned && "italic text-muted-foreground"
          )}
        >
          {value.reps}
        </span>
        {planned ? (
          <span className="text-[11px] font-semibold italic text-muted-foreground">planned</span>
        ) : (
          // Touch only: the buttons below need a hover. Hidden, not removed,
          // while selecting, so the reps column does not move.
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              onActions(s)
            }}
            aria-label={`Actions for set ${index}`}
            className={cn(
              "-my-2 -mr-2 hidden size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground active:bg-foreground/10 [@media(hover:none)]:flex",
              selectionMode && "invisible"
            )}
          >
            <MoreHorizontal className="size-5" />
          </button>
        )}
      </div>

      {!planned && s.note.trim() && (
        <p className="ml-10 flex items-start gap-1.5 pr-2 text-[11.5px] italic leading-4 text-muted-foreground">
          <FileText className="mt-0.5 size-3 shrink-0" />
          <span className="whitespace-pre-wrap">{s.note}</span>
        </p>
      )}

      {!planned && !selectionMode && (
        <div
          className="pointer-events-none absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => onEdit(s)}
            className="rounded-md bg-card/90 p-1.5 text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
            aria-label="Edit set"
          >
            <Pencil className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onNote(s)}
            className={cn(
              "rounded-md bg-card/90 p-1.5 hover:bg-foreground/10",
              s.note ? "text-primary" : "text-muted-foreground hover:text-foreground"
            )}
            aria-label={s.note ? "Edit note" : "Add note"}
          >
            <StickyNote className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(s)}
            className="rounded-md bg-card/90 p-1.5 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
            aria-label="Delete set"
          >
            <Trash2 className="size-3.5" />
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * Tap-to-act popup for a planned set, mobile's PlannedSetActionsModal. Hit
 * logs it at the target, Not hit loads the target into the form to edit, and
 * Delete removes it without a confirm.
 */
function PlannedSetDialog({
  set,
  title,
  onClose,
  onHit,
  onNotHit,
  onDelete,
}: {
  set: WorkoutSet | null
  title: string
  onClose: () => void
  onHit: (s: WorkoutSet) => void
  onNotHit: (s: WorkoutSet) => void
  onDelete: (s: WorkoutSet) => void
}) {
  if (!set) return null
  const s = set
  return (
    <Modal open={true} onClose={onClose} title={title} className="max-w-xs">
      <h2 className="text-center text-base font-semibold tabular-nums tracking-tight">
        {title}
      </h2>
      <div className="mt-4 flex flex-col gap-2">
        <button
          type="button"
          onClick={() => onHit(s)}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-secondary/30 bg-secondary/10 py-3 text-sm font-semibold text-secondary transition-colors hover:bg-secondary/20"
        >
          <Check className="size-4" />
          Hit
        </button>
        <button
          type="button"
          onClick={() => onNotHit(s)}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-foreground/15 bg-foreground/[.03] py-3 text-sm font-semibold text-foreground transition-colors hover:bg-foreground/[.07]"
        >
          <Pencil className="size-4" />
          Not hit
        </button>
        <button
          type="button"
          onClick={() => onDelete(s)}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 py-3 text-sm font-semibold text-destructive transition-colors hover:bg-destructive/20"
        >
          <Trash2 className="size-4" />
          Delete
        </button>
      </div>
    </Modal>
  )
}

/** The hover buttons of a logged set as a popup, for touch screens. */
function SetActionsDialog({
  set,
  title,
  onClose,
  onEdit,
  onNote,
  onDelete,
}: {
  set: WorkoutSet | null
  title: string
  onClose: () => void
  onEdit: (s: WorkoutSet) => void
  onNote: (s: WorkoutSet) => void
  onDelete: (s: WorkoutSet) => void
}) {
  if (!set) return null
  const s = set
  const neutral =
    "inline-flex items-center justify-center gap-2 rounded-xl border border-foreground/15 bg-foreground/[.03] py-3 text-sm font-semibold text-foreground transition-colors hover:bg-foreground/[.07]"
  return (
    <Modal open={true} onClose={onClose} title={title} className="max-w-xs">
      <h2 className="text-center text-base font-semibold tabular-nums tracking-tight">
        {title}
      </h2>
      <div className="mt-4 flex flex-col gap-2">
        <button type="button" onClick={() => onEdit(s)} className={neutral}>
          <Pencil className="size-4" />
          Edit
        </button>
        <button type="button" onClick={() => onNote(s)} className={neutral}>
          <StickyNote className="size-4" />
          {s.note ? "Edit note" : "Add note"}
        </button>
        <button
          type="button"
          onClick={() => onDelete(s)}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 py-3 text-sm font-semibold text-destructive transition-colors hover:bg-destructive/20"
        >
          <Trash2 className="size-4" />
          Delete
        </button>
      </div>
    </Modal>
  )
}
