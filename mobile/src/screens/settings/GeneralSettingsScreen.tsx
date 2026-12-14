import { useRef, useState } from "react"
import { Alert, ScrollView, StyleSheet, Text } from "react-native"
import { useWorkoutApi } from "@lift/engine-client/react"
import { guardWrite, reportWriteError } from "../../components/writeError"
import { SegmentRow, SettingsFooter, SettingsGroup } from "../../components/SettingRows"
import { useSettings, useWeightUnit } from "../../settings/SettingsProvider"
import { theme } from "../../theme/theme"
import { currentMode, setStoredMode, type ThemeMode } from "../../theme/themeMode"
import { createThemeChooser } from "../../theme/themeChooser"

export function GeneralSettingsScreen() {
  const api = useWorkoutApi()
  const unit = useWeightUnit()
  const { firstDayOfWeek } = useSettings()
  // Read once on mount; a change prompts for a restart, so nothing else
  // needs to follow it.
  const [themeMode, setThemeMode] = useState<ThemeMode>(currentMode())

  // Tracks the chosen mode itself: React state only changed after the
  // storage write, so a double tap saved twice and alerted twice.
  const chooseTheme = useRef(
    createThemeChooser(themeMode, {
      store: setStoredMode,
      show: setThemeMode,
      notify: () =>
        Alert.alert("Restart required", "Quit and reopen the app to apply the new theme.", [
          { text: "OK" },
        ]),
    })
  ).current
  function pickTheme(mode: ThemeMode) {
    chooseTheme(mode).catch((e: unknown) => reportWriteError(e, "Couldn't save theme"))
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.wrap}
    >
      <Text style={styles.section}>Units</Text>
      <SettingsGroup>
        <SegmentRow
          label="Weight unit"
          options={[
            {
              label: "kg",
              active: unit === "kg",
              onPress: () => {
                guardWrite(api.updateSettings({ weight_unit: "kg" }), "Couldn't save setting")
              },
            },
            {
              label: "lb",
              active: unit === "lb",
              onPress: () => {
                guardWrite(api.updateSettings({ weight_unit: "lb" }), "Couldn't save setting")
              },
            },
          ]}
        />
        <SegmentRow
          label="First day of week"
          options={[
            {
              label: "Sun",
              active: firstDayOfWeek === 0,
              onPress: () => {
                guardWrite(api.updateSettings({ first_day_of_week: 0 }), "Couldn't save setting")
              },
            },
            {
              label: "Mon",
              active: firstDayOfWeek === 1,
              onPress: () => {
                guardWrite(api.updateSettings({ first_day_of_week: 1 }), "Couldn't save setting")
              },
            },
          ]}
        />
      </SettingsGroup>
      <SettingsFooter>
        Weights are stored in kg; the unit only changes how they show.
      </SettingsFooter>

      <Text style={styles.section}>Appearance</Text>
      <SettingsGroup>
        <SegmentRow
          label="Theme"
          options={[
            { label: "Dark", active: themeMode === "dark", onPress: () => pickTheme("dark") },
            { label: "Light", active: themeMode === "light", onPress: () => pickTheme("light") },
          ]}
        />
      </SettingsGroup>
      <SettingsFooter>A theme change applies after the app restarts.</SettingsFooter>
    </ScrollView>
  )
}

export const settingsPageStyles = StyleSheet.create({
  wrap: { padding: theme.spacing[4], gap: theme.spacing[3] },
  section: {
    color: theme.colors.muted,
    fontSize: theme.fontSize.xs,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 1.5,
    marginTop: theme.spacing[3],
  },
})
const styles = settingsPageStyles
