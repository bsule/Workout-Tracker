import type { ComponentProps, ReactNode } from "react"
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from "react-native"
import { Ionicons } from "@expo/vector-icons"
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  type SharedValue,
} from "react-native-reanimated"
import { theme, line, tint, withAlpha } from "../theme/theme"

/**
 * The action buttons behind a swiped row (ReanimatedSwipeable's
 * renderRightActions). The tray follows the row's translation, including the
 * release spring, and fades in with the swipe's progress. Both run on the UI
 * thread, so the tray keeps up with fast flicks.
 */
export function SwipeActionTray({
  progress,
  translation,
  width,
  fade,
  style,
  children,
}: {
  progress: SharedValue<number>
  translation: SharedValue<number>
  /** How far the row opens: the tray's own width. */
  width: number
  /** Opacity over progress (0 closed, 1 fully open). */
  fade: { input: number[]; output: number[] }
  style?: StyleProp<ViewStyle>
  children: ReactNode
}) {
  const animated = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, fade.input, fade.output, Extrapolation.CLAMP),
    transform: [
      {
        translateX: interpolate(translation.value, [-width, 0], [0, width], Extrapolation.CLAMP),
      },
    ],
  }))
  return <Animated.View style={[style, animated]}>{children}</Animated.View>
}

/** One button in the tray. `kind` picks its fill and icon color. */
export function SwipeActionButton({
  kind,
  icon,
  label,
  onPress,
}: {
  kind: "edit" | "note" | "delete"
  icon: ComponentProps<typeof Ionicons>["name"]
  label: string
  onPress: () => void
}) {
  const color = { edit: theme.colors.primary, note: theme.colors.foreground, delete: theme.colors.destructive }[kind]
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.action, swipeActionFills[kind], pressed && styles.pressed]}
      hitSlop={4}
    >
      <Ionicons name={icon} size={18} color={color} />
    </Pressable>
  )
}

export const swipeActionFills = StyleSheet.create({
  edit: {
    backgroundColor: "rgba(0,119,188,0.14)",
    borderColor: "rgba(0,119,188,0.32)",
  },
  note: {
    backgroundColor: tint(0.06),
    borderColor: line(0.12),
  },
  delete: {
    backgroundColor: withAlpha(theme.colors.destructive, 0.14),
    borderColor: withAlpha(theme.colors.destructive, 0.32),
  },
})

const styles = StyleSheet.create({
  action: {
    width: 36,
    height: 36,
    borderRadius: theme.radius.md,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
  },
  pressed: {
    opacity: 0.6,
    transform: [{ scale: 0.92 }],
  },
})
