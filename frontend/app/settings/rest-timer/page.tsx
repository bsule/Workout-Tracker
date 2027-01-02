"use client"

import {
  SettingsFooter,
  SettingsGroup,
  SettingsHeading,
  SettingsPage,
  SwitchRow,
} from "@/components/settings/SettingRows"
import { EditValueRow } from "@/components/settings/EditValueRow"
import {
  useRestTimerCutoffS,
  useRestTimerEnabled,
  useSettings,
} from "@/components/settings/SettingsProvider"
import {
  checkCutoff,
  CUTOFF_MAX_S,
  CUTOFF_MIN_S,
  formatCutoff,
} from "@lift/core/restTimer"
import { TICKER_HIDE_AFTER_S } from "@lift/core/format"

export default function RestTimerSettingsPage() {
  const { update } = useSettings()
  const restTimerEnabled = useRestTimerEnabled()
  const restTimerCutoffS = useRestTimerCutoffS()

  async function setEnabled(on: boolean) {
    if (on === restTimerEnabled) return
    await update({ rest_timer_activity: on })
  }

  return (
    <SettingsPage title="Rest timer">
      <SettingsHeading>Timer preferences</SettingsHeading>
      <SettingsGroup>
        <SwitchRow
          label="Rest timer outside the app"
          subtitle="Phone app only"
          value={restTimerEnabled}
          onChange={(v) => void setEnabled(v)}
        />
        {restTimerEnabled && (
          <EditValueRow
            label="Hide timer after"
            value={formatCutoff(restTimerCutoffS)}
            initial={formatCutoff(restTimerCutoffS)}
            placeholder="6:00"
            help={`Minutes, or minutes and seconds. From ${formatCutoff(CUTOFF_MIN_S)} to ${formatCutoff(CUTOFF_MAX_S)}. Applies from your next set.`}
            check={checkCutoff}
            onSave={async ({ secs }) => {
              if (secs !== restTimerCutoffS) await update({ rest_timer_cutoff_s: secs })
            }}
          />
        )}
      </SettingsGroup>
      <SettingsFooter>
        In the phone app, the time since each set shows on the Lock Screen and in
        the Dynamic Island, or in a notification on Android.
        {restTimerEnabled
          ? ` It goes away after ${formatCutoff(restTimerCutoffS)}, when you are likely done.`
          : ""}{" "}
        These settings sync to your phone. They do not change the browser: here the
        time since your last set shows under the set list and hides after{" "}
        {TICKER_HIDE_AFTER_S / 60} minutes.
      </SettingsFooter>
    </SettingsPage>
  )
}
