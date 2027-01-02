"use client"

import {
  SettingsGroup,
  SettingsHeading,
  SettingsPage,
  SwitchRow,
} from "@/components/settings/SettingRows"
import { EditValueRow } from "@/components/settings/EditValueRow"
import { useSettings } from "@/components/settings/SettingsProvider"
import { readSettings } from "@lift/core/settings"
import { checkWeightStep, defaultStep, weightStepPatch } from "@lift/core/units"

export default function SetLoggerSettingsPage() {
  const { settings, update } = useSettings()
  const s = readSettings(settings)

  return (
    <SettingsPage title="Set logger">
      <SettingsHeading>Log a set</SettingsHeading>
      <SettingsGroup>
        <EditValueRow
          label="Weight step"
          value={`${s.weightStep} ${s.weightUnit}`}
          title={`Weight step (${s.weightUnit})`}
          initial={String(s.weightStep)}
          placeholder={String(defaultStep(s.weightUnit))}
          inputMode="decimal"
          help="How much + and - change the weight. Pounds and kilograms each keep their own number."
          check={checkWeightStep}
          onSave={async ({ step }) => {
            if (step !== s.weightStep) await update(weightStepPatch(s.weightUnit, step))
          }}
        />
      </SettingsGroup>
      <SettingsHeading>Set list</SettingsHeading>
      <SettingsGroup>
        <SwitchRow
          label="Per-set PRs"
          subtitle="A PR badge per set position, like 2PR"
          value={s.showPositionPrs}
          onChange={(v) => void update({ show_position_prs: v })}
        />
        <SwitchRow
          label="Rest time between sets"
          subtitle="How long you rested, under each set number"
          value={s.showRestTime}
          onChange={(v) => void update({ show_rest_time: v })}
        />
        <SwitchRow
          label="Time since last set"
          subtitle="A live timer under the set list"
          value={s.showTimeSinceLastSet}
          onChange={(v) => void update({ show_time_since_last_set: v })}
        />
        <SwitchRow
          label="Last time"
          subtitle="Your last session and top weights, under the set list"
          value={s.showLastTime}
          onChange={(v) => void update({ show_last_time: v })}
        />
      </SettingsGroup>
    </SettingsPage>
  )
}
