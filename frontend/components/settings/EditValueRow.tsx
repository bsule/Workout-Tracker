"use client"

import { useState } from "react"
import { PopupActions, PopupModal, modalInputClass } from "@/components/settings/PopupModal"
import { ValueRow } from "@/components/settings/SettingRows"

/** A setting the user types: a row with its value, and the popup that edits
 *  it. The web copy of mobile's components/EditValueRow.tsx. */
export function EditValueRow<T extends object>({
  label,
  value,
  title = label,
  initial,
  placeholder,
  inputMode,
  help,
  check,
  onSave,
}: {
  label: string
  /** As the row shows it. */
  value: string
  /** The popup's title, when it says more than the label. */
  title?: string
  /** The text the popup opens with. */
  initial: string
  placeholder: string
  inputMode?: "decimal"
  help: string
  /** Reads the typed text, or gives the message to show for it. */
  check: (text: string) => T | { error: string }
  /** The popup closes when this is done. */
  onSave: (typed: T) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const close = () => setOpen(false)

  async function save() {
    const typed = check(draft)
    if ("error" in typed) {
      setError(typed.error)
      return
    }
    setBusy(true)
    try {
      await onSave(typed)
      close()
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <ValueRow
        label={label}
        value={value}
        onPress={() => {
          setDraft(initial)
          setError(null)
          setOpen(true)
        }}
      />
      <PopupModal open={open} title={title} onClose={close}>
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
            inputMode={inputMode}
            aria-label={label}
            placeholder={placeholder}
            className={modalInputClass}
          />
          <p className="text-xs text-muted-foreground">{help}</p>
          {error && <p className="text-xs text-destructive">{error}</p>}
          <PopupActions onCancel={close} disabled={busy} saving={busy} />
        </form>
      </PopupModal>
    </>
  )
}
