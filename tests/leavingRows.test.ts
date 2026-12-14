/**
 * Which set rows the set logger keeps collapsed while their delete lands
 * (mobile/src/setLogger/leavingRows.ts). Once a delete is sent its id leaves
 * the pending list, but the row stays in `sets` until the refresh. A second
 * delete in that gap rebuilt the leaving list without it, so the first row
 * came back for a moment, transparent and full height.
 */
import { expect, it } from "vitest"
import { leavingRowsAfterDelete } from "../mobile/src/setLogger/leavingRows"

it("a second delete keeps the first row leaving while its delete is in flight", () => {
  // Row 1's delete was sent: out of the pending ref, still in sent.
  const next = leavingRowsAfterDelete(new Set(), new Set([1]), [2])
  expect([...next].sort()).toEqual([1, 2])
})

it("keeps rows still waiting for their exit to finish", () => {
  const next = leavingRowsAfterDelete(new Set([3]), new Set(), [4])
  expect([...next].sort()).toEqual([3, 4])
})

it("a failed delete is no longer sent, so its row comes back", () => {
  // The failure path drops the id from sent; the next delete must not hide it.
  const next = leavingRowsAfterDelete(new Set(), new Set(), [2])
  expect([...next]).toEqual([2])
})
