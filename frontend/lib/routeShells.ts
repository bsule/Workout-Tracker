/**
 * One URL for each dynamic route a tap can open. A route's shell does not
 * depend on its params (Cache Components), so fetching it once through any
 * URL serves every date and exercise. The values here are placeholders.
 */
// Next fetches the newest prefetch first, so the most urgent goes last.
export const ROUTE_SHELLS = [
  "/workouts/date/2000-01-01",
  "/exercises/0",
  "/workouts/date/2000-01-01/log/0",
  "/workouts/0/exercises/0",
]
