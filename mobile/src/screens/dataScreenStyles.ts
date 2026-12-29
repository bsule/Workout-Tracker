import { StyleSheet } from "react-native"
import { theme } from "../theme/theme"
import { settingsPageStyles } from "./settings/GeneralSettingsScreen"

// Shared by the backup, import and restore screens. Import it only from lazily
// loaded screens, so the stored palette is applied before this runs.
export const dataScreenStyles = StyleSheet.create({
  ...settingsPageStyles,
  wrap: { ...settingsPageStyles.wrap, paddingBottom: theme.spacing[8] },
  subtitle: {
    color: theme.colors.muted,
    fontSize: theme.fontSize.sm,
    lineHeight: 20,
  },
  rowTitle: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: "600",
  },
  help: {
    color: theme.colors.muted,
    fontSize: theme.fontSize.xs,
    lineHeight: 17,
  },
  error: {
    color: theme.colors.destructive,
    fontSize: theme.fontSize.sm,
  },
  actionsRow: {
    flexDirection: "row",
    gap: theme.spacing[3],
  },
  // One of two buttons in an actionsRow. Less padding than a full-width one,
  // so "Import from cloud" fits on one line at full size.
  rowButton: {
    flex: 1,
    paddingHorizontal: theme.spacing[2],
  },
  previewBox: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.md,
    padding: theme.spacing[3],
    gap: theme.spacing[2],
  },
})
