import { useMemo, useState } from "react"
import {
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TouchableWithoutFeedback,
  View,
} from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { defaultStep, formatWeight } from "@lift/core"
import {
  ONE_RM_PERCENTS,
  oneRmDisplay as toOneRmDisplay,
  oneRmKgFromDisplay,
  percentOfOneRm,
} from "@lift/core/oneRepMax"
import { theme, line, tint } from "../theme/theme"
import { NumericField } from "../components/NumericField"
import { ModalHeader } from "../components/ModalHeader"
import { useWeightUnit } from "../settings/SettingsProvider"

export function OneRepMaxScreen({ navigation }: any) {
  const unit = useWeightUnit()
  const step = defaultStep(unit)
  const [weight, setWeight] = useState<number>(unit === "kg" ? 60 : 135)
  const [reps, setReps] = useState<number>(5)

  const oneRmKg = useMemo(
    () => oneRmKgFromDisplay(weight, reps, unit),
    [weight, reps, unit]
  )

  const oneRmDisplay = toOneRmDisplay(oneRmKg, unit)

  return (
    <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
      <SafeAreaView
        style={{ flex: 1, backgroundColor: theme.colors.background }}
        edges={["top"]}
      >
        <ModalHeader title="1 Rep Max" leftIcon="close" leftLabel="Close" onLeft={() => navigation.goBack()} />

        <ScrollView
          contentContainerStyle={styles.wrap}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <View style={styles.resultCard}>
            <Text style={styles.resultLabel}>Estimated 1RM</Text>
            <View style={styles.resultRow}>
              <Text style={styles.resultValue}>
                {formatWeight(oneRmKg, unit)}
              </Text>
              <Text style={styles.resultUnit}>{unit}</Text>
            </View>
          </View>

          <View style={styles.card}>
            <NumericField
              label="Weight"
              unit={unit}
              value={weight}
              step={step}
              min={0}
              onChange={setWeight}
              allowDecimal
              boxStyle={styles.fieldBox}
              pressFeedback={false}
            />
            <NumericField
              label="Reps"
              value={reps}
              step={1}
              min={1}
              onChange={setReps}
              boxStyle={styles.fieldBox}
              pressFeedback={false}
            />
          </View>

          {oneRmDisplay > 0 && reps > 0 && (
            <View style={styles.percentCard}>
              <Text style={styles.section}>% of 1RM</Text>
              {ONE_RM_PERCENTS.map((pct) => {
                const w = percentOfOneRm(oneRmDisplay, pct, unit)
                return (
                  <View key={pct} style={styles.percentRow}>
                    <Text style={styles.percentLabel}>{pct}%</Text>
                    <Text style={styles.percentValue}>
                      {w} <Text style={styles.percentUnit}>{unit}</Text>
                    </Text>
                  </View>
                )
              })}
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </TouchableWithoutFeedback>
  )
}

const styles = StyleSheet.create({
  // The calculator's boxes are fainter than the set logger's.
  fieldBox: { borderColor: line(0.05), backgroundColor: tint(0.03) },
  wrap: { padding: theme.spacing[4], gap: theme.spacing[4] },
  resultCard: {
    backgroundColor: theme.colors.card,
    borderColor: line(0.05),
    borderWidth: 1,
    borderRadius: theme.radius.lg,
    padding: theme.spacing[5],
    alignItems: "center",
    gap: 4,
  },
  resultLabel: {
    color: theme.colors.muted,
    fontSize: theme.fontSize.xs,
    textTransform: "uppercase",
    letterSpacing: 1.5,
    fontWeight: "700",
  },
  resultRow: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  resultValue: {
    color: theme.colors.foreground,
    fontSize: 48,
    fontWeight: "800",
  },
  resultUnit: {
    color: theme.colors.muted,
    fontSize: theme.fontSize.md,
    fontWeight: "600",
  },
  card: {
    backgroundColor: theme.colors.card,
    borderColor: line(0.05),
    borderWidth: 1,
    borderRadius: theme.radius.lg,
    padding: theme.spacing[5],
    gap: theme.spacing[4],
  },
  section: {
    color: theme.colors.muted,
    fontSize: theme.fontSize.xs,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 1.5,
    marginBottom: theme.spacing[2],
  },
  percentCard: {
    backgroundColor: theme.colors.card,
    borderColor: line(0.05),
    borderWidth: 1,
    borderRadius: theme.radius.lg,
    padding: theme.spacing[4],
    gap: 0,
  },
  percentRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 8,
    borderBottomColor: line(0.05),
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  percentLabel: {
    width: 56,
    color: theme.colors.muted,
    fontSize: theme.fontSize.sm,
    fontWeight: "700",
  },
  percentValue: {
    flex: 1,
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: "700",
    textAlign: "right",
  },
  percentUnit: { color: theme.colors.muted, fontSize: 11, fontWeight: "400" },
})
