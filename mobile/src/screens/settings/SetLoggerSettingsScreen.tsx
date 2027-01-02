import { ScrollView, Text } from "react-native"
import { checkWeightStep, defaultStep, weightStepPatch } from "@lift/core/units"
import { useWorkoutApi } from "@lift/engine-client/react"
import { guardWrite } from "../../components/writeError"
import { EditValueRow } from "../../components/EditValueRow"
import { SettingsGroup, SwitchRow } from "../../components/SettingRows"
import { useSettings } from "../../settings/SettingsProvider"
import { theme } from "../../theme/theme"
import { settingsPageStyles as styles } from "./GeneralSettingsScreen"

export function SetLoggerSettingsScreen() {
  const api = useWorkoutApi()
  const { weightUnit, weightStep, showPositionPrs, showRestTime, showTimeSinceLastSet } = useSettings()

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.wrap}
      keyboardShouldPersistTaps="always"
    >
      <Text style={styles.section}>Log a set</Text>
      <SettingsGroup>
        <EditValueRow
          label="Weight step"
          value={`${weightStep} ${weightUnit}`}
          title={`Weight step (${weightUnit})`}
          initial={String(weightStep)}
          placeholder={String(defaultStep(weightUnit))}
          keyboardType="decimal-pad"
          help="How much + and - change the weight, here and on your watch. Pounds and kilograms each keep their own number."
          check={checkWeightStep}
          onSave={({ step }) => {
            if (step === weightStep) return
            guardWrite(api.updateSettings(weightStepPatch(weightUnit, step)), "Couldn't save setting")
          }}
        />
      </SettingsGroup>
      <Text style={styles.section}>Set list</Text>
      <SettingsGroup>
        <SwitchRow
          label="Per-set PRs"
          subtitle="A PR badge per set position, like 2PR"
          value={showPositionPrs}
          onChange={(v) => {
            guardWrite(api.updateSettings({ show_position_prs: v }), "Couldn't save setting")
          }}
        />
        <SwitchRow
          label="Rest time between sets"
          subtitle="How long you rested, under each set number"
          value={showRestTime}
          onChange={(v) => {
            guardWrite(api.updateSettings({ show_rest_time: v }), "Couldn't save setting")
          }}
        />
        <SwitchRow
          label="Time since last set"
          subtitle="A live timer under the set list"
          value={showTimeSinceLastSet}
          onChange={(v) => {
            guardWrite(api.updateSettings({ show_time_since_last_set: v }), "Couldn't save setting")
          }}
        />
      </SettingsGroup>
    </ScrollView>
  )
}
