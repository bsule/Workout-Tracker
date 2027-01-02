import { useState } from "react"
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native"
import { checkWeightStep, defaultStep, weightStepPatch } from "@lift/core/units"
import { useWorkoutApi } from "@lift/engine-client/react"
import { guardWrite } from "../../components/writeError"
import { DUR, deferPastAnimation } from "../../anim"
import { Button } from "../../components/Button"
import { overlayCardStyles } from "../../components/OverlayCard"
import { PopupModal } from "../../components/PopupModal"
import { SettingsGroup, SwitchRow, ValueRow } from "../../components/SettingRows"
import { useSettings } from "../../settings/SettingsProvider"
import { theme } from "../../theme/theme"
import { settingsPageStyles as styles } from "./GeneralSettingsScreen"

export function SetLoggerSettingsScreen() {
  const api = useWorkoutApi()
  const { weightUnit, weightStep, showPositionPrs, showRestTime, showTimeSinceLastSet } = useSettings()

  const [editorOpen, setEditorOpen] = useState(false)
  const [draft, setDraft] = useState("")
  const [error, setError] = useState<string | null>(null)
  function openEditor() {
    setDraft(String(weightStep))
    setError(null)
    setEditorOpen(true)
  }
  function save() {
    const typed = checkWeightStep(draft)
    if ("error" in typed) {
      setError(typed.error)
      return
    }
    const { step } = typed
    setEditorOpen(false)
    // The store commit re-renders every settings consumer; let the popup
    // fade out first.
    if (step !== weightStep) {
      deferPastAnimation(() => {
        guardWrite(api.updateSettings(weightStepPatch(weightUnit, step)), "Couldn't save setting")
      }, DUR.fade)
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <ScrollView contentContainerStyle={styles.wrap}>
        <Text style={styles.section}>Log a set</Text>
        <SettingsGroup>
          <ValueRow label="Weight step" value={`${weightStep} ${weightUnit}`} onPress={openEditor} />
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

      <PopupModal
        visible={editorOpen}
        title={`Weight step (${weightUnit})`}
        onClose={() => setEditorOpen(false)}
      >
        <TextInput
          value={draft}
          onChangeText={(t) => {
            setDraft(t)
            setError(null)
          }}
          autoFocus
          selectTextOnFocus
          keyboardType="decimal-pad"
          onSubmitEditing={save}
          placeholder={String(defaultStep(weightUnit))}
          placeholderTextColor={theme.colors.muted}
          accessibilityLabel="Weight step"
          style={editorStyles.input}
        />
        <Text style={editorStyles.help}>
          How much + and - change the weight, here and on your watch. Pounds and kilograms each keep
          their own number.
        </Text>
        {error && <Text style={editorStyles.error}>{error}</Text>}
        <View style={overlayCardStyles.actions}>
          <Button
            label="Cancel"
            variant="secondary"
            onPress={() => setEditorOpen(false)}
            style={{ flex: 1 }}
          />
          <Button label="Save" onPress={save} disabled={!draft.trim()} style={{ flex: 1 }} />
        </View>
      </PopupModal>
    </View>
  )
}

const editorStyles = StyleSheet.create({
  input: { ...overlayCardStyles.input, fontSize: theme.fontSize.base },
  help: { color: theme.colors.muted, fontSize: theme.fontSize.xs, lineHeight: 17 },
  error: { color: theme.colors.destructive, fontSize: theme.fontSize.xs },
})
