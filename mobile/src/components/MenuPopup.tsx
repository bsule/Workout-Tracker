import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  type AlertButton,
  type StyleProp,
  type ViewStyle,
} from "react-native"
import { DUR, deferPastAnimation, usePresence } from "../anim"
import { theme } from "../theme/theme"
import { OverlayCard, overlayCardStyles } from "./OverlayCard"

/**
 * The app's dropdown menus, as the system alert.
 *
 * Not a UIMenu: opened from a button in the navigation bar, iOS 26 puts it
 * straight over that button. An alert is centred and covers nothing the user
 * just tapped.
 *
 * - **No dismiss timing.** The alert is gone before `onPress` fires, so
 *   handlers run directly.
 * - **A narrow row.** An alert button is a title and nothing else. What the
 *   richer `MenuAction` carries is folded into that title below.
 *
 * ## Android
 *
 * An Android alert shows three buttons and silently drops the rest. A menu
 * that needs more is drawn as a list instead (`MenuList`). iOS never is.
 */

export type MenuAction = {
  /** Handed back to `onSelect`. */
  id: string
  title: string
  /** A second line under the title. Say why a row is disabled, or what it
   *  counts - never repeat the title. Folded into the button title in
   *  parentheses, since an alert button has no second line. */
  subtitle?: string
  /** Red title, for a row that destroys data. */
  destructive?: boolean
  /** An alert cannot grey a button out, so a disabled row is left off the
   *  alert and its `subtitle` is shown as the message instead - the "why"
   *  survives even though the row does not. */
  disabled?: boolean
  /** Marks the current choice, for a menu that picks one of a set. An alert
   *  has no checkmark, so the title is ticked instead. */
  selected?: boolean
}

function labelFor(a: MenuAction): string {
  const base = a.selected ? `✓ ${a.title}` : a.title
  return a.subtitle ? `${base} (${a.subtitle})` : base
}

/** How many buttons an Android alert can show, Cancel included. */
const ANDROID_ALERT_BUTTONS = 3

interface ListMenu {
  title: string | undefined
  message: string
  rows: MenuAction[]
  onSelect: (id: string) => void
  onDismiss: () => void
}

/** `present` for a component, and the list it must render for a menu that
 * does not fit an Android alert. The list is always null on iOS. */
function useMenu() {
  const [list, setList] = useState<ListMenu | null>(null)
  const show = useCallback(
    (
      actions: MenuAction[],
      onSelect: (id: string) => void,
      title: string | undefined,
      onDismiss: () => void
    ) => present(actions, onSelect, title, onDismiss, setList),
    []
  )
  const closed = useCallback(() => setList(null), [])
  return { show, list: list && <MenuList menu={list} onClosed={closed} /> }
}

function MenuList({ menu, onClosed }: { menu: ListMenu; onClosed: () => void }) {
  const [visible, setVisible] = useState(true)
  const { mounted, opacity } = usePresence(visible, { inMs: DUR.fade })
  useEffect(() => {
    if (!mounted) onClosed()
  }, [mounted, onClosed])

  function close() {
    if (!visible) return
    setVisible(false)
    menu.onDismiss()
  }

  if (!mounted) return null
  return (
    <OverlayCard
      opacity={opacity}
      visible={visible}
      onBackdropPress={close}
      align="center"
      hostInModal
    >
      {!!menu.title && <Text style={overlayCardStyles.title}>{menu.title}</Text>}
      {!!menu.message && <Text style={styles.message}>{menu.message}</Text>}
      <ScrollView style={overlayCardStyles.scroll}>
        {menu.rows.map((row) => (
          <Pressable
            key={row.id}
            accessibilityRole="button"
            accessibilityState={{ selected: !!row.selected }}
            unstable_pressDelay={0}
            onPress={() => {
              if (!visible) return
              close()
              deferPastAnimation(() => menu.onSelect(row.id), DUR.fade)
            }}
            style={({ pressed }) => [styles.row, pressed && styles.triggerPressed]}
          >
            <Text style={[styles.rowText, row.destructive && styles.destructive]}>
              {labelFor(row)}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
      <Pressable
        accessibilityRole="button"
        unstable_pressDelay={0}
        onPress={close}
        style={({ pressed }) => [styles.row, pressed && styles.triggerPressed]}
      >
        <Text style={[styles.rowText, styles.cancel]}>Cancel</Text>
      </Pressable>
    </OverlayCard>
  )
}

/**
 * Present the menu. Returns immediately; `onSelect` fires later, or not at all
 * if the user cancels.
 */
function present(
  actions: MenuAction[],
  onSelect: (id: string) => void,
  title: string | undefined,
  onDismiss: () => void,
  showList: (menu: ListMenu) => void
) {
  const enabled = actions.filter((a) => !a.disabled)
  if (enabled.length === 0) {
    onDismiss()
    return
  }

  // A disabled row's subtitle is the only place that says why it is disabled,
  // and the row itself cannot be shown greyed. The message carries it instead.
  const why = actions
    .filter((a) => a.disabled && a.subtitle)
    .map((a) => `${a.title}: ${a.subtitle}`)
    .join("\n")

  // One more for Cancel.
  if (Platform.OS === "android" && enabled.length + 1 > ANDROID_ALERT_BUTTONS) {
    showList({ title, message: why, rows: enabled, onSelect, onDismiss })
    return
  }

  const buttons: AlertButton[] = enabled.map((a) => ({
    text: labelFor(a),
    style: a.destructive ? "destructive" : "default",
    onPress: () => {
      onDismiss()
      onSelect(a.id)
    },
  }))
  // Last, so iOS puts it at the bottom of the stack.
  buttons.push({ text: "Cancel", style: "cancel", onPress: onDismiss })

  Alert.alert(title ?? "", why || undefined, buttons, {
    cancelable: true,
    onDismiss,
  })
}

/**
 * The menu on its own, for a caller that owns the open state - the set
 * logger's overflow menu, whose button lives in the native header while the
 * menu belongs to the screen.
 *
 * Renders nothing of its own. It presents the alert when `visible` turns true and calls
 * `onClose` once the alert is gone, so the caller's flag tracks reality.
 */
export function MenuPopup({
  visible,
  onClose,
  actions,
  onSelect,
  title,
}: {
  visible: boolean
  onClose: () => void
  actions: MenuAction[]
  /** Receives the `id` of the chosen row. */
  onSelect: (id: string) => void
  /** Optional heading above the rows. */
  title?: string
}) {
  // The latest props, read at press time rather than captured when the alert
  // was presented. An alert is a native window: it outlives the render that
  // opened it, and the actions behind it can change while it is up.
  const live = useRef({ actions, onSelect, onClose })
  live.current = { actions, onSelect, onClose }

  const { show, list } = useMenu()
  const shown = useRef(false)
  useEffect(() => {
    if (!visible) {
      shown.current = false
      return
    }
    // Guard against a re-render while the alert is already up: presenting a
    // second one would stack two windows over each other.
    if (shown.current) return
    shown.current = true
    show(
      live.current.actions,
      (id) => live.current.onSelect(id),
      title,
      () => {
        shown.current = false
        live.current.onClose()
      }
    )
  }, [visible, title, show])

  return list
}

/**
 * A trigger and its menu. The trigger is whatever you pass as children; a tap
 * on it presents the alert.
 */
export function MenuButton({
  actions,
  onSelect,
  onOpenChange,
  title,
  accessibilityLabel,
  style,
  children,
}: {
  actions: MenuAction[]
  onSelect: (id: string) => void
  /** For a caller that must hold something still while the menu is up. */
  onOpenChange?: (open: boolean) => void
  title?: string
  accessibilityLabel?: string
  style?: StyleProp<ViewStyle>
  children: ReactNode
}) {
  // No open state to hold: the alert is a native window, so there is nothing
  // in this tree to keep in sync with it.
  const open = useRef(false)
  const { show, list } = useMenu()
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? title}
        onPress={() => {
          if (open.current) return
          open.current = true
          onOpenChange?.(true)
          show(actions, onSelect, title, () => {
            open.current = false
            onOpenChange?.(false)
          })
        }}
        unstable_pressDelay={0}
        style={({ pressed }) => [style, pressed && styles.triggerPressed]}
      >
        {children}
      </Pressable>
      {list}
    </>
  )
}

const styles = StyleSheet.create({
  triggerPressed: { opacity: 0.55 },
  message: { color: theme.colors.muted, fontSize: theme.fontSize.sm },
  row: { minHeight: 48, justifyContent: "center" },
  rowText: { color: theme.colors.foreground, fontSize: theme.fontSize.md },
  destructive: { color: theme.colors.destructive },
  cancel: { color: theme.colors.muted, fontWeight: "600" },
})
