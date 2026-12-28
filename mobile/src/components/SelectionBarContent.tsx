import { Pressable, StyleSheet, Text } from "react-native"
import { Ionicons } from "@expo/vector-icons"
import { theme, withAlpha } from "../theme/theme"

/** Cancel, "N selected" and the destructive action. Each screen wraps these
 *  in its own animated row. */
export function SelectionBarContent({
  count,
  actionLabel,
  onClear,
  onAction,
}: {
  count: number
  actionLabel: string
  onClear: () => void
  onAction: () => void
}) {
  return (
    <>
      <Pressable
        onPress={onClear}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel="Cancel selection"
        style={styles.cancelBtn}
      >
        <Ionicons name="close" size={22} color={theme.colors.foreground} />
      </Pressable>
      <Text style={styles.count}>{count} selected</Text>
      <Pressable
        onPress={onAction}
        hitSlop={8}
        accessibilityRole="button"
        style={({ pressed }) => [styles.actionBtn, pressed && { opacity: 0.85 }]}
      >
        <Ionicons name="trash-outline" size={16} color={theme.colors.destructive} />
        <Text style={styles.actionText}>{actionLabel}</Text>
      </Pressable>
    </>
  )
}

const styles = StyleSheet.create({
  cancelBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  count: {
    flex: 1,
    color: theme.colors.foreground,
    fontSize: theme.fontSize.md,
    fontWeight: "700",
  },
  actionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: theme.colors.destructive,
    backgroundColor: withAlpha(theme.colors.destructive, 0.10),
  },
  actionText: {
    color: theme.colors.destructive,
    fontSize: theme.fontSize.sm,
    fontWeight: "700",
  },
})
