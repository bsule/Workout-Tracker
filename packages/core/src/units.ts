export type WeightUnit = "kg" | "lb"

export const KG_PER_LB = 0.45359237
export const LB_PER_KG = 1 / KG_PER_LB

/** Convert a stored kg value into the user's display unit. Null/undefined → 0. */
export function fromKg(kg: number | null | undefined, unit: WeightUnit): number {
  if (kg == null || !Number.isFinite(kg)) return 0
  return unit === "kg" ? kg : kg * LB_PER_KG
}

/** Convert a value entered by the user (in their display unit) to kg for storage. */
export function toKg(value: number, unit: WeightUnit): number {
  if (!Number.isFinite(value)) return 0
  return unit === "kg" ? value : value * KG_PER_LB
}

/** Round to a sensible precision for display: 1 decimal in either unit. */
export function roundForDisplay(value: number, unit: WeightUnit): number {
  if (!Number.isFinite(value)) return 0
  return Math.round(value * 10) / 10
}

/** Round a set's weight for display: 1 decimal, but a weight that has at most
 *  two stays exact, so any +/- step (checkWeightStep allows two decimals) shows
 *  and reloads what was saved. The tight tolerance covers only the float noise
 *  of a lb value stored in kg; a converted weight (100 kg = 220.46 lb) still
 *  rounds to 220.5. */
export function roundSetWeight(value: number, unit: WeightUnit): number {
  const quarter = Math.round(value * 4) / 4
  if (Math.abs(value - quarter) < 1e-6) return quarter
  const hundredth = Math.round(value * 100) / 100
  return Math.abs(value - hundredth) < 1e-9 ? hundredth : roundForDisplay(value, unit)
}

/** Display a stored kg value in the user's unit, rounded sensibly.
 *  Null (cardio rows with no weight) renders as "-". */
export function formatWeight(kg: number | null | undefined, unit: WeightUnit): string {
  if (kg == null) return "-"
  return String(roundSetWeight(fromKg(kg, unit), unit))
}

/** Default +/- step for the unit. lb=5, kg=2.5. */
export function defaultStep(unit: WeightUnit): number {
  return unit === "kg" ? 2.5 : 5
}

/** The largest +/- step the user can set, in the display unit. */
export const WEIGHT_STEP_MAX = 100

/** The user's own +/- step for their unit, or the unit's default. Each unit
 *  keeps its own number, so 2.5 set in lb never becomes 2.5 kg. */
export function weightStep(settings: {
  weight_unit: WeightUnit
  weight_step_kg?: number
  weight_step_lb?: number
}): number {
  const unit = settings.weight_unit
  const own = unit === "kg" ? settings.weight_step_kg : settings.weight_step_lb
  return typeof own === "number" && own > 0 && own <= WEIGHT_STEP_MAX ? own : defaultStep(unit)
}

/** The settings change that stores a step for this unit. */
export function weightStepPatch(
  unit: WeightUnit,
  step: number
): { weight_step_kg: number } | { weight_step_lb: number } {
  return unit === "kg" ? { weight_step_kg: step } : { weight_step_lb: step }
}

/** A typed step, to two decimals, or the message to show for it. "2,5" is 2.5:
 *  the decimal key types a comma in some regions. */
export function checkWeightStep(text: string): { step: number } | { error: string } {
  const typed = text.trim().replace(",", ".")
  const step = /^(\d+\.?\d*|\.\d+)$/.test(typed) ? Math.round(Number(typed) * 100) / 100 : 0
  if (!(step > 0 && step <= WEIGHT_STEP_MAX)) {
    return { error: `Enter a number above 0, up to ${WEIGHT_STEP_MAX}.` }
  }
  return { step }
}

/**
 * Comparison key for a stored kg weight, quantized to 0.01 kg.
 *
 * Two sets that display the same weight can hold different kg floats. A weight
 * typed in lb converts to a long float (135 lb -> 61.23496995 kg), while the
 * FitNotes CSV kg column carries only two decimals (61.23) — and our own
 * .fitnotesdb export rounds the same way, so a round trip produces the mismatch
 * too. Comparing the raw floats let that noise outrank the reps tiebreak: the
 * imported row sorted above an equal one, and an older 135x7 stopped dominating
 * a newer 135x5, which then took the PR star.
 *
 * 0.01 kg is finer than any display step (0.1 lb is 0.045 kg) and far coarser
 * than the noise. The smallest real plate increment is 0.25 kg, so nothing
 * genuinely different collapses. Quantizing beats a tolerance compare because
 * it stays transitive, which the PR domination rule needs.
 *
 * Use it for every weight *comparison*. Keep the raw kg for display and export.
 */
export function weightKey(kg: number | null | undefined): number {
  if (kg == null || !Number.isFinite(kg)) return 0
  return Math.round(kg * 100)
}
