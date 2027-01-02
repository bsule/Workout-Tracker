"use client"

import { useState } from "react"
import {
  SettingsGroup,
  SettingsHeading,
  SettingsPage,
  SwitchRow,
  ValueRow,
} from "@/components/settings/SettingRows"
import { PopupActions, PopupModal, modalInputClass } from "@/components/settings/PopupModal"
import { useSettings } from "@/components/settings/SettingsProvider"
import { readSettings } from "@lift/core/settings"
import { checkWeightStep, defaultStep, weightStepPatch } from "@lift/core/units"

export default function SetLoggerSettingsPage() {
  const { settings, update } = useSettings()
  const s = readSettings(settings)

  const [editorOpen, setEditorOpen] = useState(false)
  const [draft, setDraft] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function openEditor() {
    setDraft(String(s.weightStep))
    setError(null)
    setEditorOpen(true)
  }

  async function save() {
    const typed = checkWeightStep(draft)
    if ("error" in typed) {
      setError(typed.error)
      return
    }
    setBusy(true)
    try {
      if (typed.step !== s.weightStep) await update(weightStepPatch(s.weightUnit, typed.step))
      setEditorOpen(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingsPage title="Set logger">
      <SettingsHeading>Log a set</SettingsHeading>
      <SettingsGroup>
        <ValueRow
          label="Weight step"
          value={`${s.weightStep} ${s.weightUnit}`}
          onPress={openEditor}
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

      <PopupModal
        open={editorOpen}
        title={`Weight step (${s.weightUnit})`}
        onClose={() => setEditorOpen(false)}
      >
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <input
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value)
              setError(null)
            }}
            autoFocus
            type="text"
            inputMode="decimal"
            aria-label="Weight step"
            placeholder={String(defaultStep(s.weightUnit))}
            className={modalInputClass}
          />
          <p className="text-xs text-muted-foreground">
            How much + and - change the weight. Pounds and kilograms each keep their own number.
          </p>
          {error && <p className="text-xs text-destructive">{error}</p>}
          <PopupActions onCancel={() => setEditorOpen(false)} disabled={busy} saving={busy} />
        </form>
      </PopupModal>
    </SettingsPage>
  )
}
