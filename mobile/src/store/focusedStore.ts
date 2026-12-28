const returnListeners = new Map<string, Set<() => void>>()

type ReturnState = {
  index?: number
  routes: readonly { key?: string; state?: ReturnState }[]
}

/** Resolve the destination before a pop, or after a native pop updated state. */
export function getReturnRouteKey(
  state: ReturnState | undefined,
  departingKey: string,
  returnRouteKey?: string
): string | undefined {
  if (returnRouteKey != null) return returnRouteKey
  if (!state) return undefined
  const departingIndex = state.routes.findIndex((route) => route.key === departingKey)
  const index = departingIndex < 0 ? (state.index ?? 0) : departingIndex - 1
  let route = state.routes[index]
  // Main contains tabs: only the selected tab is about to become visible.
  while (route?.state) route = route.state.routes[route.state.index ?? 0]
  return route?.key
}

/** Refresh only the route about to be revealed, including its visible page. */
export function prepareScreenReturn(routeKey: string | undefined) {
  if (routeKey == null) return
  for (const listener of returnListeners.get(routeKey) ?? []) listener()
}

export function subscribeScreenReturn(routeKey: string, listener: () => void): () => void {
  let listeners = returnListeners.get(routeKey)
  if (!listeners) {
    listeners = new Set()
    returnListeners.set(routeKey, listeners)
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (!listeners.size) returnListeners.delete(routeKey)
  }
}
