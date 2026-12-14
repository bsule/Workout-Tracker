/**
 * Double-tap guards for actions that read data the screen has not refreshed
 * yet (mobile/src/state/claims.ts, mobile/src/setLogger/plannedClaims.ts).
 *
 * A second tap that lands before the engine refresh sees the same rows as the
 * first. Without a claim it acts on the same planned set (overwriting the
 * first tap's numbers) or starts the same workout twice.
 */
import { describe, expect, it, vi } from "vitest"
import { createClaims, runClaimed } from "../mobile/src/state/claims"
import { claimNextPlannedSet, releaseLandedPlannedSets } from "../mobile/src/setLogger/plannedClaims"

const planned = (id: number) => ({ id, is_planned: true })
const logged = (id: number) => ({ id, is_planned: false })

describe("createClaims", () => {
  it("refuses a second claim on the same key until it is released", () => {
    const claims = createClaims<number>()
    expect(claims.claim(7)).toBe(true)
    expect(claims.claim(7)).toBe(false)
    expect(claims.has(7)).toBe(true)
    claims.release(7)
    expect(claims.has(7)).toBe(false)
    expect(claims.claim(7)).toBe(true)
  })

  it("keeps different keys apart", () => {
    const claims = createClaims<number>()
    expect(claims.claim(1)).toBe(true)
    expect(claims.claim(2)).toBe(true)
  })

  it("retain drops the claims the predicate rejects", () => {
    const claims = createClaims<number>()
    claims.claim(1)
    claims.claim(2)
    claims.retain((id) => id === 2)
    expect(claims.has(1)).toBe(false)
    expect(claims.has(2)).toBe(true)
  })
})

describe("runClaimed (Start workout)", () => {
  it("a double tap on Start sends one start command", async () => {
    const claims = createClaims<number>()
    const start = vi.fn(async () => {})
    await Promise.all([runClaimed(claims, 4, start), runClaimed(claims, 4, start)])
    expect(start).toHaveBeenCalledOnce()
  })

  it("stays claimed after a success, so a tap before the refresh does nothing", async () => {
    const claims = createClaims<number>()
    const start = vi.fn(async () => {})
    await runClaimed(claims, 4, start)
    await runClaimed(claims, 4, start)
    expect(start).toHaveBeenCalledOnce()
  })

  it("a failure frees the key and still rejects, so the caller reports it", async () => {
    const claims = createClaims<number>()
    const start = vi.fn().mockRejectedValueOnce(new Error("closed")).mockResolvedValueOnce(undefined)
    await expect(runClaimed(claims, 4, start)).rejects.toThrow("closed")
    await runClaimed(claims, 4, start)
    expect(start).toHaveBeenCalledTimes(2)
  })
})

describe("logging against planned sets", () => {
  it("a double tap on stale rows logs two different planned sets", () => {
    const claims = createClaims<number>()
    // Both taps read the same rows: the first write has not refreshed them.
    const rows = [logged(1), planned(2), planned(3)]
    expect(claimNextPlannedSet(rows, claims)?.id).toBe(2)
    expect(claimNextPlannedSet(rows, claims)?.id).toBe(3)
  })

  it("returns nothing once every planned set is taken", () => {
    const claims = createClaims<number>()
    const rows = [planned(2)]
    expect(claimNextPlannedSet(rows, claims)?.id).toBe(2)
    expect(claimNextPlannedSet(rows, claims)).toBeUndefined()
  })

  it("a failed write frees its set for the next tap", () => {
    const claims = createClaims<number>()
    const rows = [planned(2), planned(3)]
    claimNextPlannedSet(rows, claims)
    claims.release(2)
    expect(claimNextPlannedSet(rows, claims)?.id).toBe(2)
  })

  it("keeps a claim while the rows still show the set planned, and drops it once logged", () => {
    const claims = createClaims<number>()
    claimNextPlannedSet([planned(2), planned(3)], claims)
    // A refresh from before the write landed: still planned, still claimed.
    releaseLandedPlannedSets([planned(2), planned(3)], claims)
    expect(claims.has(2)).toBe(true)
    // The write landed.
    releaseLandedPlannedSets([logged(2), planned(3)], claims)
    expect(claims.has(2)).toBe(false)
  })

  it("drops a claim whose set is gone", () => {
    const claims = createClaims<number>()
    claimNextPlannedSet([planned(2)], claims)
    releaseLandedPlannedSets([], claims)
    expect(claims.has(2)).toBe(false)
  })
})
