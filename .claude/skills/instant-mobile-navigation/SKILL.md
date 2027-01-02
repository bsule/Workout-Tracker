---
name: instant-mobile-navigation
description: Use when a screen, detail page, logger, or date view in the React Native (Expo) mobile app (mobile/) feels slow to open — freezes, hangs, or janks for a moment before the transition starts, taps feel laggy, or navigating to a workout/day/exercise screen stutters before appearing.
---

# Instant Mobile Navigation

## Overview

A screen that "freezes for a second, then opens" is almost never the navigation library. It's the **JS thread blocked by heavy synchronous work before the transition can start** — React Navigation native-stack mounts the destination's React tree *first*, then animates. If first render (or a tab unfreeze) is expensive, the slide can't begin.

**Core principle: make the first paint cheap, defer heavy work past the transition, and open via a lightweight stack push — not into a frozen pre-mounted tab.**

Workout data comes from the Rust engine through the async query hooks in `@lift/engine-client/react`. "Heavy work" = handling a large reply on the JS thread (a whole day from `useWorkoutByDate`, every page of `useFullExerciseHistory`) and rendering it, plus large subtrees (SVG charts, per-row `Animated.Value`s, `Swipeable`s).

## The levers (in priority order)

### 1. Don't navigate into a pre-mounted tab — push a stack screen
`MainTabs` uses `freezeOnBlur` (see `RootNavigator.tsx`). Navigating to a tab with `navigation.navigate("Main", { screen: "Calendar" })` **unfreezes every pre-mounted tab on the same JS frame** (DayScreen, ExercisesScreen, etc. all re-render, and catch up on their queries, at once). That fan-out *is* the freeze. Instead push a dedicated stack screen that reuses the same component:

```tsx
// SLOW: unfreezes all tabs
navigation.navigate("Main", { screen: "Calendar", params: { date } })
// FAST: keeps tabs frozen, mounts one fresh screen
navigation.navigate("CalendarDate", { date })
```

`CalendarDate` is a stack-registered instance of `CalendarScreen` existing for exactly this reason. Use the stack push for any "open at a target" navigation from a screen that sits above `MainTabs` (ExerciseDetail, SetLogger).

The pushed `CalendarDate` instance never writes the shared ActiveDate context; only the Calendar tab does (`if (!pushed) setActiveDate(...)` in `CalendarScreen.tsx`). A glance at a date from SetLogger must not move the Today tab underneath it. On mount it also clears its `date` param in a `requestIdleCallback`, so the clear does not re-render during the first frames of the slide.

**Exception — DayScreen's "Open calendar":** DayScreen is already a Main tab. Its date-header menu switches to the Calendar *tab* (`navigation.navigate("Calendar", { date })`), not a stacked `CalendarDate` page — the user wants the tab, not another stack screen. `CalendarScreen` always applies an incoming `date` param even if it matches the current string (the tab stays mounted; the user may have paged months), then clears the param so a later re-focus does not replay it.

### 2. Defer the destination's heavy work past the animation
Render cheap chrome synchronously; fill heavy content in a `requestIdleCallback`, so it lands once the JS thread is free instead of blocking the first frame. (`InteractionManager` is gone in React Native 0.88; by 0.86 it was already a `setImmediate` stub that did not wait for animations.) Gate **both the heavy render and the heavy query** on a `ready` flag: deferring the JSX but still running the query on first render doesn't help. Gate the query with `enabled`, not `active`: an inactive query still reads once when nothing is cached.

```tsx
const [ready, setReady] = useState(false)
useEffect(() => {
  const id = requestIdleCallback(() => setReady(true))
  return () => cancelIdleCallback(id)
}, [])
// ...
const workoutQuery = useWorkoutByDate(date, {
  ...useScreenQueryOptions(true),
  enabled: ready, // query gated too
})
const gym = ready ? queryValue(workoutQuery, null)?.gym ?? null : null
return <>{grid}{ready && <DayWorkoutContent date={date} />}</>
```

A pre-mounted tab instance runs the callback at app start, so `ready` is already true there — no regression; only fresh stack pushes defer. See `CalendarScreen.tsx`.

### 3. Make the query lazy
Don't compute derived data the default view doesn't need. If a screen defaults to one tab but eagerly reads `useFullExerciseHistory` for the other tabs, pass `enabled: false` until one of those tabs opens (the set logger starts the read on press-in).

### 4. Fire the tap immediately
Inside a `ScrollView`, `Pressable` waits ~130ms (press-in/scroll disambiguation) before reacting. Add `unstable_pressDelay={0}` so the press fires instantly — matches the repo's history calendar button (`HistoryDayCard`) and the "+" tab.

### 5. Keep the tap handler synchronous
Never `await` a `WorkoutApi` command before `navigation.navigate`: the navigation would wait for the engine's reply, behind every command already queued. Send it, give it an error path (`mobile/src/components/writeError.ts`), and navigate. Defer id resolution like SetLogger, which creates the workout and exercise in the first Save's `log_set`.

### 6. (Optional) Cheaper, shorter animation
A short animation hides a small first-render hitch. The stack default is `animationDuration: 180` (`stackScreenOptions` in `RootNavigator.tsx`), and `CalendarDate` uses 120.

## Common mistakes

| Symptom | Cause | Fix |
|---|---|---|
| ~1s freeze before the slide starts | Heavy first render blocks the JS thread | Defer with `requestIdleCallback` (lever 2) |
| Opening a date/day screen freezes | Navigated into a frozen tab → fan-out unfreeze | Push the stack screen instead (lever 1) |
| Deferred the JSX but still slow | The query still ran on mount | Pass `enabled: ready` too (lever 2) |
| Tap feels laggy before anything happens | `Pressable` press-in delay in a ScrollView | `unstable_pressDelay={0}` (lever 4) |
| Pop is fast but push is slow | Cost is in mounting the destination, not unmounting | Confirms levers 1–3; not a navigator problem |

## Red flags — stop

- `navigation.navigate("Main", { screen: ... })` to open a target view from a stack screen — prefer the dedicated stack-pushed screen.
- A pushed screen that runs `useWorkoutByDate` / `useFullExerciseHistory` with no `enabled` gate on first render.
- Deferring a heavy subtree's render but leaving its query ungated.
- `await` between a tap and `navigation.navigate`.
- "It's the navigation library / animation duration" — measure first; a freeze *before* motion is first-render cost.
