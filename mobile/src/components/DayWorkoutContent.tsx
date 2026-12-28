import { useEffect, useRef } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import type { WorkoutExercise } from "@lift/core"
import { queryValue, useWorkoutByDate, useWorkoutApi } from "@lift/engine-client/react"
import { useScreenQueryOptions } from "../engine/screenQuery"
import { reportWriteError } from "./writeError"
import { createClaims, runClaimed } from "../state/claims"
import { Button } from "./Button"
import { CategoryPill } from "./CategoryPill"
import { NotePreview } from "./NotePreview"
import { SetList } from "./SetList"
import { isCardioCategory } from "@lift/core/setLogger"
import { isEmptyExercise, isEmptyWorkoutShell } from "@lift/core/workouts"
import { pressedStyle } from "../theme/pressable"
import { line, theme, tint } from "../theme/theme"
import { todayString } from "../dates"

interface Props {
  date: string
  onPressExercise: (workoutId: number, weId: number) => void
}

export function DayWorkoutContent({ date, onPressExercise }: Props) {
  const api = useWorkoutApi()
  // One start per workout: the banner stays up until the refresh lands.
  const startClaims = useRef(createClaims<number>()).current
  // Prepared before a screen above pops back, like the old snapshot read.
  const workoutQuery = useWorkoutByDate(date, useScreenQueryOptions(true))
  const workout = queryValue(workoutQuery, null)
  // Free the claim once the workout is no longer planned here, so a restore
  // that puts it back to planned can start it again.
  useEffect(() => {
    startClaims.retain((id) => workout?.id === id && workout.status === "planned")
  }, [workout, startClaims])

  // Still reading: nothing, not a claim that the day is empty.
  if (workoutQuery.status === "loading") return null

  // Same rule as DayScreen: rows with no sets and no note are leftovers of the
  // picker flow, and a shell holding only those is not a workout yet.
  const exercises = workout?.exercises.filter((we) => !isEmptyExercise(we)) ?? []
  if (!workout || (exercises.length === 0 && isEmptyWorkoutShell(workout))) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyText}>No workout on this day.</Text>
      </View>
    )
  }

  const isFuture = date > todayString()

  return (
    <View style={{ gap: theme.spacing[3] }}>
      {workout.status === "planned" && (
        <View style={[styles.banner, isFuture ? styles.bannerFuture : styles.bannerToday]}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.bannerTitle}>
              Planned workout
            </Text>
            <Text style={styles.bannerSub}>
              {isFuture
                ? "Edit targets now; start when the day arrives."
                : "Sets shown are targets, not logged yet."}
            </Text>
          </View>
          {!isFuture && (
            <Button
              label="Start"
              onPress={() => {
                const id = workout.id
                runClaimed(startClaims, id, () => api.startPlannedWorkout(id)).catch((e: unknown) =>
                  reportWriteError(e, "Couldn't start workout")
                )
              }}
            />
          )}
        </View>
      )}

      {exercises.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>No exercises logged.</Text>
        </View>
      ) : (
        <View style={{ gap: theme.spacing[3] }}>
          {exercises.map((we) => (
            <ExerciseRow
              key={we.id}
              we={we}
              onPress={() => onPressExercise(workout.id, we.id)}
            />
          ))}
        </View>
      )}
    </View>
  )
}

function ExerciseRow({
  we,
  onPress,
}: {
  we: WorkoutExercise
  onPress: () => void
}) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.exerciseCard, pressedStyle(pressed)]}>
      <View style={styles.exerciseHeader}>
        <View style={styles.exerciseTitleCol}>
          <Text style={styles.exerciseName} numberOfLines={1}>
            {we.exercise.name}
          </Text>
          <NotePreview note={we.note} style={styles.exerciseNote} />
        </View>
        <CategoryPill slug={we.exercise.category} />
      </View>
      {we.sets.length === 0 ? (
        <Text style={styles.addFirst}>+ Add first set</Text>
      ) : (
        <SetList sets={we.sets} isCardio={isCardioCategory(we.exercise.category)} showNotes />
      )}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  empty: {
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderStyle: "dashed",
    padding: theme.spacing[5],
    alignItems: "center",
  },
  emptyText: { color: theme.colors.muted, fontSize: theme.fontSize.sm },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    padding: theme.spacing[4],
  },
  bannerToday: {
    borderColor: theme.colors.primary,
    backgroundColor: "rgba(0,119,188,0.10)",
  },
  bannerFuture: {
    borderColor: theme.colors.border,
    backgroundColor: tint(0.02),
  },
  bannerTitle: { color: theme.colors.foreground, fontWeight: "700", fontSize: theme.fontSize.sm },
  bannerSub: { color: theme.colors.muted, fontSize: theme.fontSize.xs },
  exerciseCard: {
    backgroundColor: theme.colors.background,
    borderColor: line(0.18),
    borderWidth: 1,
    borderRadius: theme.radius.lg,
    overflow: "hidden",
  },
  exerciseHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    paddingLeft: theme.spacing[3],
    paddingRight: theme.spacing[2],
    paddingVertical: theme.spacing[3],
    backgroundColor: tint(0.1),
    borderBottomColor: line(0.18),
    borderBottomWidth: 1,
  },
  exerciseTitleCol: { flex: 1, gap: 2 },
  exerciseNote: {
    color: theme.colors.muted,
    fontSize: theme.fontSize.xs,
    lineHeight: 15,
  },
  exerciseName: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.md,
    fontWeight: "800",
    letterSpacing: -0.3,
  },
  addFirst: { color: theme.colors.primary, padding: theme.spacing[4], fontSize: theme.fontSize.sm },
})
