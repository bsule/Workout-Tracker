import { useEffect, useRef } from "react"
import { StyleSheet, Text, View } from "react-native"
import type { Workout } from "@lift/core"
import { useWorkoutApi } from "@lift/engine-client/react"
import { Button } from "./Button"
import { reportWriteError } from "./writeError"
import { createClaims, runClaimed } from "../state/claims"
import { theme, tint } from "../theme/theme"
import { todayString } from "../dates"

/** Starts the day's planned workout, at most once until the refresh lands. */
export function usePlannedStart(workout: Workout | null | undefined) {
  const api = useWorkoutApi()
  // `status` stays "planned" until the refresh lands, so a double tap on
  // Start passed the check twice and sent two start commands.
  const startClaims = useRef(createClaims<number>()).current
  // Free the claim once the workout is no longer planned here, so a restore
  // that puts it back to planned can start it again.
  useEffect(() => {
    startClaims.retain((id) => workout?.id === id && workout.status === "planned")
  }, [workout, startClaims])
  return () => {
    if (!workout || workout.status !== "planned") return
    const id = workout.id
    runClaimed(startClaims, id, () => api.startPlannedWorkout(id)).catch((e: unknown) =>
      reportWriteError(e, "Couldn't start workout")
    )
  }
}

export function PlannedBanner({
  date,
  onStart,
  callOutToday = false,
}: {
  date: string
  onStart: () => void
  /** Say "today" in the title when `date` is today. */
  callOutToday?: boolean
}) {
  const today = todayString()
  const isFuture = date > today
  return (
    <View style={[styles.banner, isFuture ? styles.bannerFuture : styles.bannerToday]}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.bannerTitle}>
          {callOutToday && date === today ? "You have a planned workout today" : "Planned workout"}
        </Text>
        <Text style={styles.bannerSub}>
          {isFuture
            ? "Edit targets now; start when the day arrives."
            : "Sets shown are targets, not logged yet."}
        </Text>
      </View>
      {!isFuture && <Button label="Start" onPress={onStart} />}
    </View>
  )
}

const styles = StyleSheet.create({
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
})
