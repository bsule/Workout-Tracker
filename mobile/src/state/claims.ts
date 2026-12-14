/**
 * Keys a tap has already acted on whose result the screen does not show yet.
 * A fast second tap reads the same stale rows as the first, so it checks here
 * before acting on the same row or workout again.
 */
export interface Claims<K> {
  has(key: K): boolean
  /** True when `key` was free and is now held. */
  claim(key: K): boolean
  release(key: K): void
  /** Keep only the claims `keep` accepts. */
  retain(keep: (key: K) => boolean): void
}

export function createClaims<K>(): Claims<K> {
  const held = new Set<K>()
  return {
    has: (key) => held.has(key),
    claim(key) {
      if (held.has(key)) return false
      held.add(key)
      return true
    },
    release(key) {
      held.delete(key)
    },
    retain(keep) {
      for (const key of [...held]) if (!keep(key)) held.delete(key)
    },
  }
}

/**
 * Run `action` unless `key` is already claimed. A success keeps the claim (the
 * refresh that shows the result is still on its way); a failure frees it and
 * rejects, so the caller can report it and the user can try again.
 */
export async function runClaimed<K>(
  claims: Claims<K>,
  key: K,
  action: () => Promise<unknown>
): Promise<void> {
  if (!claims.claim(key)) return
  try {
    await action()
  } catch (error) {
    claims.release(key)
    throw error
  }
}
