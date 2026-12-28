import type { ComponentProps, ReactNode } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import { Ionicons } from "@expo/vector-icons"
import { theme } from "../theme/theme"

export function ModalHeaderButton({
  icon,
  size = 28,
  label,
  onPress,
}: {
  icon: ComponentProps<typeof Ionicons>["name"]
  size?: number
  label: string
  onPress: () => void
}) {
  return (
    <Pressable onPress={onPress} hitSlop={12} accessibilityRole="button" accessibilityLabel={label} style={styles.headerSideBtn}>
      <Ionicons name={icon} size={size} color={theme.colors.foreground} />
    </Pressable>
  )
}

/** Title row of a modal page: a left button, a centred title, and an optional
 *  right button (else a spacer that keeps the title centred). */
export function ModalHeader({
  title,
  leftIcon,
  leftIconSize,
  leftLabel,
  onLeft,
  right,
}: {
  title: string
  leftIcon: ComponentProps<typeof Ionicons>["name"]
  leftIconSize?: number
  leftLabel: string
  onLeft: () => void
  right?: ReactNode
}) {
  return (
    <View style={styles.header}>
      <ModalHeaderButton icon={leftIcon} size={leftIconSize} label={leftLabel} onPress={onLeft} />
      <Text style={styles.title}>{title}</Text>
      {right ?? <View style={styles.headerSideBtn} />}
    </View>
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
})
