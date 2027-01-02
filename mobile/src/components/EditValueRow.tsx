import { useState } from "react"
import { StyleSheet, Text, type KeyboardTypeOptions } from "react-native"
import { DUR, deferPastAnimation } from "../anim"
import { theme } from "../theme/theme"
import { PopupActions, PopupError, PopupInput, PopupModal } from "./PopupModal"
import { ValueRow } from "./SettingRows"

/** A setting the user types: a row with its value, and the popup that edits
 *  it. Web has the same in components/settings/EditValueRow.tsx.
 *
 *  The ScrollView around it needs keyboardShouldPersistTaps="always". Without
 *  it that ScrollView takes the first tap on Save just to close the keyboard,
 *  even though the popup is drawn in its own window. */
export function EditValueRow<T extends object>({
  label,
  value,
  title = label,
  initial,
  placeholder,
  keyboardType,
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
  keyboardType: KeyboardTypeOptions
  help: string
  /** Reads the typed text, or gives the message to show for it. */
  check: (text: string) => T | { error: string }
  /** Runs once the popup has faded out. */
  onSave: (typed: T) => void
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState("")
  const [error, setError] = useState<string | null>(null)
  const close = () => setOpen(false)

  function save() {
    const typed = check(draft)
    if ("error" in typed) {
      setError(typed.error)
      return
    }
    close()
    // The store commit re-renders every settings consumer; let the popup
    // fade out first.
    deferPastAnimation(() => onSave(typed), DUR.fade)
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
      <PopupModal visible={open} title={title} onClose={close}>
        <PopupInput
          value={draft}
          onChangeText={(t) => {
            setDraft(t)
            setError(null)
          }}
          autoFocus
          selectTextOnFocus
          autoCorrect={false}
          keyboardType={keyboardType}
          returnKeyType="done"
          onSubmitEditing={save}
          placeholder={placeholder}
          accessibilityLabel={label}
        />
        <Text style={styles.help}>{help}</Text>
        {error && <PopupError>{error}</PopupError>}
        <PopupActions onCancel={close} onSave={save} disabled={!draft.trim()} />
      </PopupModal>
    </>
  )
}

const styles = StyleSheet.create({
  help: { color: theme.colors.muted, fontSize: theme.fontSize.xs, lineHeight: 17 },
})
