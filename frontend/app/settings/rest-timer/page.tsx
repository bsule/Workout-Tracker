"use client"

import { useState } from "react"
import {
  SettingsFooter,
  SettingsGroup,
  SettingsHeading,
  SettingsPage,
  SwitchRow,
  ValueRow,
} from "@/components/settings/SettingRows"
import { PopupActions, PopupModal, modalInputClass } from "@/components/settings/PopupModal"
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

  const [editorOpen, setEditorOpen] = useState(false)
  const [draft, setDraft] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function openEditor() {
    setDraft(formatCutoff(restTimerCutoffS))
    setError(null)
    setEditorOpen(true)
  }

  async function setEnabled(on: boolean) {
    if (on === restTimerEnabled) return
    await update({ rest_timer_activity: on })
  }

  async function save() {
    const typed = checkCutoff(draft)
    if ("error" in typed) {
      setError(typed.error)
      return
    }
    const { secs } = typed
    setBusy(true)
    try {
      if (secs !== restTimerCutoffS) {
        await update({ rest_timer_cutoff_s: secs })
      }
      setEditorOpen(false)
    } finally {
      setBusy(false)
    }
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
          <ValueRow
            label="Hide timer after"
            value={formatCutoff(restTimerCutoffS)}
            onPress={openEditor}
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

      <PopupModal open={editorOpen} title="Hide timer after" onClose={() => setEditorOpen(false)}>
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
            placeholder="6:00"
            className={modalInputClass}
          />
          <p className="text-xs text-muted-foreground">
            Minutes, or minutes and seconds. From {formatCutoff(CUTOFF_MIN_S)} to{" "}
            {formatCutoff(CUTOFF_MAX_S)}. Applies from your next set.
          </p>
          {error && <p className="text-xs text-destructive">{error}</p>}
          <PopupActions onCancel={() => setEditorOpen(false)} disabled={busy} saving={busy} />
        </form>
      </PopupModal>
    </SettingsPage>
  )
}
