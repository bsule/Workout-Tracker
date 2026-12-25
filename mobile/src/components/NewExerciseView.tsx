import { useRef, useState } from "react"
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native"
import { Ionicons } from "@expo/vector-icons"
import type { Exercise } from "@lift/core"
import { useWorkoutApi } from "@lift/engine-client/react"
import { exerciseNameFromSearch } from "@lift/core/format"
import { defaultKindForCategory } from "@lift/core/setLogger"
import { Button } from "./Button"
import { createExerciseSubmit } from "./newExerciseSubmit"
import { CategoryChips } from "./CategoryChips"
import { Input } from "./Input"
import { theme } from "../theme/theme"

/** The "New Exercise" form inside the exercise picker (screen and sheet). */
export function NewExerciseView({
  onBack,
  onCreated,
  initialName = "",
  initialCategory,
}: {
  initialName?: string
  initialCategory?: string | null
  onBack: () => void
  onCreated: (ex: Exercise) => void
}) {
  const api = useWorkoutApi()
  const [name, setName] = useState(() => exerciseNameFromSearch(initialName))
  const [category, setCategory] = useState<string>(initialCategory ?? "chest")
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Set once the exercise exists: the button stays off, so a second tap
  // cannot make a duplicate while navigation takes over.
  const [created, setCreated] = useState(false)
  const onCreatedRef = useRef(onCreated)
  onCreatedRef.current = onCreated
  const submit = useRef(
    createExerciseSubmit({
      setSubmitting,
      setError,
      onCreated: (ex) => {
        setCreated(true)
        onCreatedRef.current(ex)
      },
    })
  ).current

  function onCreate() {
    if (!name.trim()) return
    // Cardio is distance_time, like the built-in cardio exercises, so its
    // minutes x level sets take no PR stars.
    void submit(() =>
      api.createExercise({
        name: name.trim(),
        category,
        kind: defaultKindForCategory(category),
      })
    )
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={styles.header}>
        <Pressable onPress={onBack} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back" style={styles.headerSideBtn}>
          <Ionicons name="chevron-back" size={26} color={theme.colors.foreground} />
        </Pressable>
        <Text style={styles.title}>New Exercise</Text>
        <View style={styles.headerSideBtn} />
      </View>

      <ScrollView
        contentContainerStyle={styles.newWrap}
        keyboardShouldPersistTaps="handled"
      >
        <Input
          label="Name"
          value={name}
          onChangeText={setName}
          placeholder="e.g. Bench Press"
          autoFocus
          autoCapitalize="words"
          autoCorrect={false}
        />

        <View style={{ gap: 6 }}>
          <Text style={styles.fieldLabel}>Category</Text>
          <CategoryChips selected={category} onSelect={setCategory} />
        </View>

        {error && <Text style={styles.error}>{error}</Text>}

        <Button
          label="Create exercise"
          onPress={onCreate}
          loading={submitting}
          disabled={!name.trim() || created}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: theme.spacing[4],
    paddingVertical: theme.spacing[3],
  },
  headerSideBtn: { width: 32, alignItems: "center" },
  title: { color: theme.colors.foreground, fontSize: theme.fontSize.md, fontWeight: "700" },
  newWrap: {
    padding: theme.spacing[4],
    gap: theme.spacing[5],
  },
  fieldLabel: {
    color: theme.colors.muted,
    fontSize: theme.fontSize.xs,
    textTransform: "uppercase",
    letterSpacing: 1.2,
    fontWeight: "700",
  },
  error: { color: theme.colors.destructive, fontSize: theme.fontSize.sm },
})
