import type { Claims } from "../state/claims"

type PlannedRow = { id: number; is_planned?: boolean }

/**
 * The first planned set that no earlier tap is already logging, claimed for
 * this tap. Two taps before the engine refresh read the same rows; without
 * the claim both logged the first planned set, the second tap's numbers
 * replaced the first's, and the next planned set stayed unlogged.
 */
export function claimNextPlannedSet<S extends PlannedRow>(
  sets: readonly S[],
  claims: Claims<number>
): S | undefined {
  const next = sets.find((s) => s.is_planned && !claims.has(s.id))
  if (next) claims.claim(next.id)
  return next
}

/** Drop the claims whose set the rows now show logged, or no longer show. */
export function releaseLandedPlannedSets(sets: readonly PlannedRow[], claims: Claims<number>) {
  claims.retain((id) => sets.some((s) => s.id === id && s.is_planned))
}
