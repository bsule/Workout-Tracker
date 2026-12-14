/**
 * The rows to keep collapsed after a new delete: the ones still waiting for
 * their exit (`pending`), the ones whose delete is sent but not yet gone from
 * `sets` (`sent`), and the new ones. Without `sent`, a second delete before
 * the first one's refresh brought the first row back for a moment.
 */
export function leavingRowsAfterDelete(
  pending: ReadonlySet<number>,
  sent: ReadonlySet<number>,
  ids: readonly number[]
): Set<number> {
  return new Set([...pending, ...sent, ...ids])
}
