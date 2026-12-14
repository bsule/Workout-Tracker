import { useRef } from "react"
import { Alert, type AlertButton, type AlertOptions } from "react-native"

/**
 * One confirm alert at a time per button. A fast double tap used to stack
 * two alerts, and confirming both ran the action twice (two cloud pushes
 * against the daily quota, two replace imports).
 */
export interface ConfirmGate {
  open: boolean
}

export function createConfirmGate(): ConfirmGate {
  return { open: false }
}

export function useConfirmGate(): ConfirmGate {
  return useRef(createConfirmGate()).current
}

/**
 * Alert.alert, unless this gate's last alert is still up. Every button and a
 * dismissal close the gate. False when the alert was not shown.
 */
export function alertOnce(
  gate: ConfirmGate,
  title: string,
  message: string,
  buttons: AlertButton[],
  options?: AlertOptions
): boolean {
  if (gate.open) return false
  gate.open = true
  const close = () => {
    gate.open = false
  }
  Alert.alert(
    title,
    message,
    buttons.map((button) => ({
      ...button,
      onPress: (value?: string) => {
        close()
        button.onPress?.(value)
      },
    })),
    {
      ...options,
      onDismiss: () => {
        close()
        options?.onDismiss?.()
      },
    }
  )
  return true
}

/**
 * Cancel or a destructive confirm button. True only when the user confirms;
 * a second tap while the alert is up resolves false and shows nothing.
 */
export function confirmOnce(
  gate: ConfirmGate,
  title: string,
  message: string,
  confirmText: string
): Promise<boolean> {
  return new Promise((resolve) => {
    const shown = alertOnce(
      gate,
      title,
      message,
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
        { text: confirmText, style: "destructive", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) }
    )
    if (!shown) resolve(false)
  })
}
