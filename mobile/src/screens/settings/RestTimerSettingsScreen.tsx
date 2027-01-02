import { LayoutAnimation, Platform, ScrollView, View } from "react-native"
import { useWorkoutApi } from "@lift/engine-client/react"
import { guardWrite, reportWriteError } from "../../components/writeError"
import { EXPAND_ANIM } from "../../anim"
import { EditValueRow } from "../../components/EditValueRow"
import {
  SettingsFooter,
  SettingsGroup,
  SwitchRow,
} from "../../components/SettingRows"
import {
  checkCutoff,
  CUTOFF_MAX_S,
  CUTOFF_MIN_S,
  formatCutoff,
  restTimer,
} from "../../restTimer"
import { useSettings } from "../../settings/SettingsProvider"
import { theme } from "../../theme/theme"
import { settingsPageStyles } from "./GeneralSettingsScreen"

export function RestTimerSettingsScreen() {
  const api = useWorkoutApi()
  const { restTimerEnabled, restTimerCutoffS } = useSettings()

  function setEnabled(on: boolean) {
    if (on === restTimerEnabled) return
    // The timer follows the saved setting, so it changes once the write lands.
    api.updateSettings({ rest_timer_activity: on }).then(
      () => {
        // The cutoff row appears or goes away under the switch.
        LayoutAnimation.configureNext(EXPAND_ANIM)
        if (on) restTimer.enable()
        else restTimer.disable()
      },
      (e: unknown) => reportWriteError(e, "Couldn't save setting")
    )
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <ScrollView
        contentContainerStyle={settingsPageStyles.wrap}
        keyboardShouldPersistTaps="always"
      >
        <SettingsGroup>
          <SwitchRow
            label="Rest timer outside the app"
            value={restTimerEnabled}
            onChange={setEnabled}
          />
          {restTimerEnabled && (
            <EditValueRow
              label="Hide timer after"
              value={formatCutoff(restTimerCutoffS)}
              initial={formatCutoff(restTimerCutoffS)}
              placeholder="6:00"
              keyboardType="numbers-and-punctuation"
              help={`Minutes, or minutes and seconds. From ${formatCutoff(CUTOFF_MIN_S)} to ${formatCutoff(CUTOFF_MAX_S)}. Applies from your next set.`}
              check={checkCutoff}
              onSave={({ secs }) => {
                if (secs === restTimerCutoffS) return
                guardWrite(api.updateSettings({ rest_timer_cutoff_s: secs }), "Couldn't save setting")
              }}
            />
          )}
        </SettingsGroup>
        <SettingsFooter>
          {Platform.OS === "ios"
            ? "After each set, the time since that set shows in the Dynamic Island and on the Lock Screen."
            : "After each set, the time since that set shows in a notification."}
          {restTimerEnabled
            ? " It goes away at the time above, when you are likely done."
            : ""}
        </SettingsFooter>
      </ScrollView>
    </View>
  )
}
