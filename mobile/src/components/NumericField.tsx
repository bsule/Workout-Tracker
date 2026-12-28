import { useEffect, useReducer, useState } from "react"
import { Pressable, StyleSheet, Text, TextInput, View, type StyleProp, type ViewStyle } from "react-native"
import { acceptClockText, acceptNumericText, formatCardioTime, stepNumericValue } from "@lift/core/setLogger"
import { pressedStyle } from "../theme/pressable"
import { theme, line } from "../theme/theme"

export function NumericField({
  label,
  unit,
  value,
  step,
  min,
  onChange,
  allowDecimal = false,
  clock = false,
  boxStyle,
  pressFeedback = true,
}: {
  label: string
  unit?: string
  value: number
  step: number
  min: number
  onChange: (v: number) => void
  allowDecimal?: boolean
  /** Cardio time: shows and takes minutes as a clock ("32:00", "32:18"). */
  clock?: boolean
  /** Border and fill of the three boxes, where a screen differs. */
  boxStyle?: StyleProp<ViewStyle>
  pressFeedback?: boolean
}) {
  const accept = (t: string) => (clock ? acceptClockText(t) : acceptNumericText(t, allowDecimal))
  const show = (v: number) => (clock ? formatCardioTime(v) : String(v))
  const stepBy = (delta: number) =>
    onChange(clock ? Math.max(min, value + delta) : stepNumericValue(value, delta, min))
  // Local text state so intermediate input like "1." doesn't get clobbered
  // by a re-render (which would format value back to "1" and drop the dot).
  // We only resync from `value` when it differs from what the current text
  // parses to: that's the "external change" path (+/-, edit-mode load).
  const [text, setText] = useState<string>(() => show(value))
  // A refused edit changes no state, so this forces the render that puts the
  // native text back to `text`.
  const [, refuse] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    const parsed = accept(text)?.value
    if (parsed !== value) {
      setText(show(value))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" }}>
        <Text style={styles.fieldLabel}>{label}</Text>
        {unit && <Text style={styles.fieldUnit}>{unit}</Text>}
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Pressable
          onPress={() => stepBy(-step)}
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${label}`}
          style={({ pressed }) => [styles.stepBtn, boxStyle, pressFeedback && pressedStyle(pressed)]}
        >
          <Text style={styles.stepBtnText}>−</Text>
        </Pressable>
        <TextInput
          value={text}
          onChangeText={(t) => {
            // Text that is not a number ("1.2.3") is refused, so what the
            // field shows is always what Save stores.
            const next = accept(t)
            if (!next) {
              refuse()
              return
            }
            setText(next.text)
            onChange(next.value)
          }}
          // A cardio time uses the decimal pad too: its "." key types the ":"
          // (acceptClockText). A text keyboard with a real ":" key switched
          // layouts and autocorrected, so digits typed after ":" were lost.
          keyboardType={allowDecimal || clock ? "decimal-pad" : "number-pad"}
          selectTextOnFocus
          accessibilityLabel={label}
          style={[styles.numericInput, boxStyle]}
        />
        <Pressable
          onPress={() => stepBy(step)}
          accessibilityRole="button"
          accessibilityLabel={`Increase ${label}`}
          style={({ pressed }) => [styles.stepBtn, boxStyle, pressFeedback && pressedStyle(pressed)]}
        >
          <Text style={styles.stepBtnText}>+</Text>
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  fieldLabel: {
    color: theme.colors.muted,
    fontSize: theme.fontSize.xs,
    letterSpacing: 1.5,
    textTransform: "uppercase",
    fontWeight: "700",
  },
  fieldUnit: { color: theme.colors.muted, fontSize: 10, textTransform: "uppercase" },
  stepBtn: {
    width: 48,
    height: 48,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: line(0.12),
    backgroundColor: "transparent",
    alignItems: "center",
    justifyContent: "center",
  },
  stepBtnText: { color: theme.colors.foreground, fontSize: 22, fontWeight: "600" },
  numericInput: {
    flex: 1,
    height: 48,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: line(0.12),
    backgroundColor: "transparent",
    color: theme.colors.foreground,
    fontSize: 24,
    fontWeight: "700",
    textAlign: "center",
  },
})
