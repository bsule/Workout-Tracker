# Tests

[Vitest](https://vitest.dev) suite for `@lift/core` — the TypeScript "brain"
shared by the web and mobile clients. Run from the repo root:

```bash
npm test            # one-shot (vitest run)
npm run test:watch  # watch mode
```

Vitest transpiles the core's raw `.ts` on the fly, so there's nothing to build
first. Tests import the core through its published `exports` subpaths
(`@lift/core/units`, `@lift/core/store/...`, `@lift/core/import`, etc.) — the
same surface the clients use. A few suites also cover pure logic modules that
live under `mobile/src`; they import those by relative path.

## Layout

| File | Covers |
|------|--------|
| `units.test.ts` | kg/lb conversion, display formatting |
| `seed.test.ts` | bundled exercise seed (id space, `isSeedId`) |
| `blob.test.ts` | gzip serialize/parse + schema migrations v1→v9 (incl. day notes) |
| `indexes.test.ts` | snapshot → query indexes |
| `materialize.test.ts` | view-model mapping, Brzycki 1RM, durations |
| `queries.test.ts` | fuzzy match, exercise/workout/calendar/day-note queries |
| `records.test.ts` | top-weight-per-rep records, overall and per position |
| `lastTimeParity.test.ts` | the fixture (`engine-parity/last_time.json`) that the engine's `last_time` query is checked against: the TypeScript history query and "Last time" card functions over seeded histories |
| `mutations.test.ts` | every store mutation + cascade behavior (incl. `setDayNote`, and the `created_at` the set logger passes) |
| `prs.test.ts` | PR / historical-PR / position-PR computation, and live flags matching a from-scratch pass after edits, deletes and sets logged on a past day |
| `predictPrFlags.test.ts` | the set logger's tap-time PR preview (`predictPrFlags` in `prs.ts`) matches the flags the store saves, over a random run of sets and over bursts of sets tapped before any is written (a fast double tap on Save), and a tie with an earlier set is never a record |
| `prsParity.test.ts` | randomized parity check: the incremental PR scan vs. pairwise rules |
| `importLookups.test.ts` | randomized parity with plain scans: where the FitNotes CSV and JSON importers put exercise rows and sets (Merge and Replace, planned sets, repeated exercises in a day), and the multi-exercise PR pass against pairwise rules (orphan rows, rows kept by identity and order) |
| `deleteSets.test.ts` | batched multi-set delete: one notification, records promoted |
| `fitnotesCsv.test.ts` | FitNotes CSV import (incl. synthetic sample in `fixtures/`, built-in exercise names, kind mismatch with a built-in, deleted exercises, spacing and Unicode forms) |
| `export.test.ts` | CSV/JSON exporters (JSON includes `day_notes`) |
| `duplicateGyms.test.ts` | a Replace import does not add saved gyms a second time, and `dedupeGyms` (run on every load and cloud pull) drops exact-name duplicate gym rows an older import left, saving the fix |
| `sameDateAndGymCase.test.ts` | the JSON import keeps one workout per date (a file workout joins that day's workout whatever its gym; a second session's sets go after the first's; re-importing stays a no-op), and gym names that differ only in case are one gym: `createGym` returns the saved one, `patchWorkout` and imports store the saved spelling, `renameGym` refuses another gym's name in any case and carries every spelling of its own, and a `rename_gym` op replays after a crash |
| `fitnotesDb.test.ts` | FitNotes DB export (`buildFitnotesDb`, real skeleton, sql.js) includes sets on built-in exercises, which live in `SEED_EXERCISES` rather than `snap.exercises`, alongside custom ones, and keeps note-only days (a workout with no exercises, a day note with no workout) as workout rows with the day's comment |
| `importExportFixes.test.ts` | FitNotes CSV Merge re-import adds nothing (each saved set matches one file set, new sets go after existing ones) and CSV Replace clears day notes; the JSON backup keeps planned work (`workouts[].status`, `exercises[].planned_sets`, never in `sets`) through export, import and a repeated merge, and keeps deleted custom exercises deleted (`custom_exercises[].is_deleted`) without deleting a live one of the same name |
| `importSaveFailure.test.ts` | an import whose save fails rejects with `ImportNotSavedError` (the data is applied and the store retries), while a store closed meanwhile is a plain failure |
| `snapshotJson.test.ts` | JSON export ↔ import round-trip (incl. note-only days, built-in exercises map to their seed ids unless the kind differs, deleted built-ins, collapsed spacing) |
| `webRouteShells.test.ts` | web instant navigation: Cache Components stays on, every dynamic page has a prefetched shell (`ROUTE_SHELLS`), and every level with sibling pages has a `template.tsx` that drops the page left behind |
| `webFreshOnReturn.test.ts` | `FreshOnReturn` catches a page that is still loading itself, so a tap on a slow network cannot loop into the error screen |
| `webResumeRetry.test.ts` | the request Next makes for a page opened by its address is retried after a drop, a cut-off reply or a server error, and the installed Next still makes it under that name |
| `webRecovery.test.ts` | Browser recovery copies: account isolation, previous/daily retention, unflushed edits before cloud replacement, failed writes, corruption fallback, repeated restores, the daily copy's age, undo swaps, and a copy that moved after it was picked |
| `skipUnchangedSave.test.ts` | a save with nothing new (every tab hide) writes nothing and keeps the restore points; every case that still needs a write (failed or partial save, edits during a save, bulk edits, log replay, first file, fallback or repaired copy, replace, account switch) still gets one |
| `skipUnchangedSaveRandom.test.ts` | seeded random sequences of edits, hides, failed writes and log clears, cleared storage, reloads with and without a final save, account switches and replaces: a reload always gives the last in-memory data |
| `persist.test.ts` | crash-log replay (incl. `set_day_note`), `runBatched`, flush, the counts each write passes to storage, a flush during a replace, account switches during hydrate/restore, edits during a slow save, sign-out joining an active save, fallback past damaged copies, and refusal to overwrite unreadable or newer-schema data |
| `previewRemote.test.ts` | looking at the cloud copy (`previewRemote`, used by the conflict dialog and restore screens) keeps the device's etag, so the next Sync now is still refused instead of overwriting a newer cloud copy; taking the copy (`applyRemoteBytes`) adopts its etag |
| `syncAccounts.test.ts` | late downloads and previews after account switches, encoding across credential changes, and late upload acknowledgements after closing a transport |
| `authApi.test.ts` | the /auth client both apps share: token header, error messages, 204, and the 401 hook |
| `authSessions.test.ts` | web/mobile auth handlers ignore delayed profile success and 401 responses after logout/login (controlled hooks and HTTP, no rendered UI) |
| `snapshotWorker.test.ts` | actual worker JSON/gzip round-trip on a Node worker thread; a worker that crashes or cannot start finishes waiting saves on the main thread and is not started again that session, while an encode error the worker reports is still a failed save |
| `saveSyncSafety.test.ts` | web save and sync safety: a cloud copy that cannot be applied (a newer app's) leaves the device's etag alone so the next push is still refused; a failed save right after hydrate does not fail the load and keeps the crash log; OPFS is used only with `createWritable`; an IndexedDB write that aborts at commit rejects and leaves the crash log; sign-out detaches the store even when its final save fails, so no retry writes after the editor lock is released |
| `snapshotBody.test.ts` | bounded snapshot uploads with missing, oversized or dishonest Content-Length; cancellation when streamed bytes exceed the limit |
| `engineQueryEnabled.test.ts` | disabled history queries perform no reads or return prefetch, while covered screens still preload when enabled |
| `sync.test.ts` | `CloudflareTransport` wire protocol (mocked `fetch`), the `?device=` id on pushes only, and `createDeviceIdSource` (one id per install, survives broken storage) |
| `ownWrite.test.ts` | the worker's conditional write (`cloudflare/src/sync/ownWrite.ts`) on an in-memory R2: a push refused only by the same device's own lost-reply push is accepted, while another device's write, a write racing the retry, a reinstall, an app that sends no device id, and a cloud copy from before the change all still refuse |
| `watchLink.test.ts` | the phone side of the Apple Watch app (`mobile/src/watch`): the theme, category colors, form seed, day and timer it sends; a set sent twice is saved once, planned sets are logged in place, late sets leave the timer alone; other accounts' sets wait, an engine failure keeps the queue in order, sign-out empties the watch |
| `watchTargets.test.ts` | the Swift files the watch targets share are links to one copy, and `PhoneState.swift` has the same top-level fields as the state the phone sends |
| `syncClock.test.ts` | the "last synced" clock and `maybeAutoSync()`: first automatic push without a prior manual sync, due-time checks (20-hour period), failure cooldown (15 minutes), and empty-store/conflict guards |
| `syncSkipUnchanged.test.ts` | both sync paths skip the upload only when nothing changed and the cloud still holds the last upload: restart, edits (also during the HEAD), repair without a commit, cloud moved or empty, pull, sign-in, HEAD unsupported, and force push reading the etag by HEAD, and a stalled HEAD timing out |
| `syncSkipRandom.test.ts` | random web histories (edits, restarts, pulls, restores, a second device, lost replies, HEAD failures): every successful sync leaves the cloud decoding to the local data. The same check on the real native engine, plus its dirty flag, is `scripts/engine/sync-native.test.ts` (needs Rust, not run by `npm test`: `npx vitest run --config scripts/engine/vitest.config.mts sync-native`) |
| `sharedHelpers.test.ts` | the helpers both clients share, lifted from the mobile screens: settings defaults (`readSettings`, which ignores the retired `show_one_rm` key), dates and the month grid, day/record/ago labels, durations and rest labels, the empty-workout and empty-exercise rules, set-form prefill, gym name matching and rename checks, the name a new exercise takes from a search (`exerciseNameFromSearch`) |
| `setLogger.test.ts` | set-logger rules both clients use (`@lift/core/setLogger`): form seed order, cardio and weight validation, rest editing, position counting, pairing saved rows with their tap-time placeholders (`matchPendingAdds`), Last time card helpers |
| `setRows.test.ts` | set-row rules both clients share (`@lift/core/setLogger`): an edit that leaves the weight field alone keeps the stored kg and the PR stars (`editedWeight`), cardio rows as a clock and level and weightless rows as distance/time (`setValueText`), the position a "Set N PR" badge names (`setPositions`, matching prs.ts past queued targets and a second run on one date), numeric field input that refuses "1.2.3" (`acceptNumericText`), +/- steps without float noise (`stepNumericValue`), and new cardio exercises defaulting to `distance_time` with no PR stars (`defaultKindForCategory`) |
| `exerciseStats.test.ts` | History / Graph / Summary derivations (`@lift/core/exerciseStats`): past days only, last-session pick, chart values and axis steps, the mobile chart's tiles (everything visible is drawn at any scroll offset, mounted tiles are capped), rep-record rows |
| `cardioDisplay.test.ts` | cardio on every set-logger tab (`@lift/core/setLogger`, `@lift/core/exerciseStats`): times as clocks (`formatCardioTime`, signed for "since first"), the Graph tab's Total time / Longest / Top level metrics with their labels, values and axis text, the Summary tab's one-row-per-level records with Longest / Level / Recent sorts and no 1RM, and pins that weight exercises show exactly what they did before |
| `categoryStyles.test.ts` | the category styles model (`@lift/core/categoryStyles`): slugs, entry parsing, label/color edits, add/reset/remove |

Additional suites cover logic modules that live in `mobile/src` instead of the
core. They import those files by relative path. They render no components.

| File | Covers |
|------|--------|
| `describeSnapshot.test.ts` | the mobile cloud preview counts: native's answer is used without parsing on the JS thread, `parse` keeps the copies native leaves to it (and their errors), an oversized copy is not parsed, and an older development build without the function still works; `engine-parity/describe.json` is shared with `crates/lift-codec/tests/describe.rs` |
| `monthPaging.test.ts` | calendar month geometry and paging offsets (the module now lives in `@lift/core/monthPaging`; mobile re-exports it) |
| `sameHistory.test.ts` | history-equality check that skips mobile re-renders (`@lift/core/exerciseStats`; mobile re-exports it) |
| `webStorageMove.test.ts` | the web account-store move: `users/<username>` to `accounts/<id>` in IndexedDB (on `fake-indexeddb`, one transaction) and OPFS (an in-memory directory tree; copy then delete, and a copy cut short runs again) |
| `focusedStore.test.ts` | the screen-return registry in `mobile/src/store/focusedStore.ts` (`getReturnRouteKey`, `prepareScreenReturn`, `subscribeScreenReturn`), which refreshes only the route a pop is about to reveal (the selected tab, or the exact pushed calendar instance) |
| `screenReturnNavigation.test.ts` | the screen-return hook reads the live nested navigator state rather than sending the refresh to Main (React hooks and navigation context mocked, the return registry real) |
| `swipeHold.test.ts` | `SwipeHold`, which defers a commit until a swipe ends |
| `pickerLifecycle.test.ts` | picker interaction readiness after native transitions and cancelled swipes, mode changes, stale frame callbacks and cleanup; idle preloading, route reuse, preparation after returning to Main, and cancellation on blur/unmount |
| `openingBackGuard.test.ts` | early Back-button coalescing, opening versus closing completion, and real stack-router preservation of Main/logger keys when removing the originating picker before replaying Back |
| `workoutPickerGuard.test.ts` | rapid add-button taps open the picker once, reset and navigation-error recovery, stale touch rejection, selection after a cancelled swipe, and accessibility activation |
| `dayRollover.test.ts` | the active date after a night in the background (`mobile/src/state/dayRollover.ts`): it moves to the new today, but not off a day the user picked, not within 4 hours of a set logged on the old day, and not while a popup or stack screen is open (it waits for that to close) |
| `themeAlpha.test.ts` | translucent fills taken from the mobile palette (`withAlpha`): dark mode keeps its exact values, light mode uses its own colors |
| `claims.test.ts` | double-tap guards on stale rows (`mobile/src/state/claims.ts`, `setLogger/plannedClaims.ts`): two fast Saves log two different planned sets instead of the same one twice, a claim ends once the rows show the set logged, and Start workout sends one command, freeing it again on failure |
| `confirmOnce.test.ts` | one confirm alert at a time (`mobile/src/components/confirmOnce.ts`, `react-native` mocked): a double tap shows one alert, every button and a dismissal close it, and the promise form resolves true only on confirm |
| `calendarGoToDate.test.ts` | "Go to date" on the real stack router: from the calendar pushed over an exercise it pops back to the existing Main (a plain navigate stacks a second one), and from the Calendar tab it stays on the one Main |
| `setLoggerWorkoutQueries.test.ts` | the set logger reads its workout by date or by id, never both: the unused hook is disabled, so no `workout:0` read (real engine client, React hooks mocked) |
| `useTick.test.ts` | the rest ticker redraws once per change of its count (`useTick`, `watchElapsed`): just after each second, not while hidden, the 30 minute cutoff, an anchor ahead of the clock, an early timeout, and one wake a second, and the same text as the old 100ms interval (up to 1s late after a clock change) over 31 minutes of stalls, clock changes and new anchors |
| `newExerciseSubmit.test.ts` | the new-exercise form creates once: the button stays off after a success, a double tap during the create sends one, and a failure lets the user retry |
| `pickerListLive.test.ts` | the preloaded exercise picker's list stays live only while Main or the picker is on top, so it does not re-read after every set logged under another screen |
| `leavingRows.test.ts` | rows kept collapsed after a delete include ones whose delete is sent but not back yet, so a quick second delete does not bring the first row back |
| `themeChooser.test.ts` | the theme setting saves and shows "Restart required" once per change, even on a double tap |
| `restTimerPlan.test.ts` | rest timer rules (`@lift/core/restTimer`, re-exported by `mobile/src/restTimer/plan.ts`): cutoff parse/format/clamp, start vs. update vs. end, settings defaults and blob round-trip, that the two `RestTimerAttributes.swift` copies match, source guards on the iOS cutoff (armed for an adopted timer, ends only its own activity), and what the "since last set" ticker counts from (`lastSetAnchorMs`, and `tickerAnchor` after a manual reset or stop, which only applies on the workout day it was made on) |
| `restTimerController.test.ts` | rest timer controller call order against a mocked native bridge and `react-native` (Android permission), with settings and the anchor set read from an engine client: Reset timer / Stop timer (native calls, the in-memory mark, `clearMark`), and what the timer does when the set it counts from is deleted, its workout is deleted, or a Stop or Reset came before it |
| `accountStore.test.ts` | the mobile account store keyed by user id: a `users/<username>` store moves to `accounts/<id>` once, before the engine opens; a rename keeps the same store; an existing account store is never overwritten; a fresh account creates no folder first; a failed move refuses to load |
| `signOut.test.ts` | mobile sign-out: the rest timer ends and its reset/stop mark is cleared, a restore point is saved, the engine session closes, and the next sign-in waits for that close |

### Rust engine client

Suites for `@lift/engine-client` (the TypeScript side of the Rust engine) and
the mobile code built on it. They run against fake transports, a fake Wasm
factory, `fake-indexeddb` and mocked Expo modules; the Rust parity suites are
under `engine-parity/` and `scripts/engine/`.
History replies are compared byte for byte with the implementation they replaced
in `crates/lift-native/tests/history_page.rs` (`cargo test`).

| File | Covers |
|------|--------|
| `engineClient.test.ts` | the session client: late reads dropped after close, serialized commands, failed commands not blocking later ones, replacements bumping the generation, selective invalidation |
| `engineReadSharing.test.ts` | read sharing in the query cache: two subscribers or a subscriber and a prefetch share one read, a read asked for behind a queued command runs after it, a commit mid-read starts a fresh read and a prefetch that joined it still ends current, and back-to-back commands refresh a subscriber once |
| `workoutApiPatch.test.ts` | `updateWorkout`, Start, finish and the session note send one command and read nothing back (so a workout deleted meanwhile raises no false error); `patchWorkout` keeps its read-back for the web |
| `engineQueryCache.test.ts` | retained results (no blank frame on reopen, no refetch while idle, catch-up on resubscribe), `prefetch`, the paged whole-history read from one revision, calendar invalidation on exercise edits, the Last time card's read (what makes it stale, a switch mid-read, held saves), and the query hook under StrictMode double subscribe, unmount mid-read, a key change, a covered screen, and `queryValue` throwing a failed read |
| `engineSessions.test.ts` | one account session at a time: a late open closes before the next account starts |
| `engineDataApi.test.ts` | imports and uploads share the command queue; replace refuses a changed local version; a restore refuses a slot that a save has moved |
| `engineCaptureQueue.test.ts` | restore points wait for earlier saves but never hold up a later one; unchanged data skips the restore point; close waits for a capture in flight |
| `engineSync.test.ts` | the snapshot HTTP wire (conditional ETags, byte ranges), preview not adopting the cloud etag, late results after close |
| `engineAutoSync.test.ts` | engine sync on mobile: Sync now, the 412 prompt once per cloud etag, quota errors, preview, force push (including during a push already running, and one retry when the cloud moves after the preview), pull, and `maybeAutoSync` (never synced, signed out, empty, not due, conflict open) |
| `engineBrowserStorage.test.ts` | the browser worker store: atomic commits and receipts, stale writers refused, replacement generations |
| `engineWorkerRuntime.test.ts` | the worker runtime that ships to the browser: open, commands, retried command ids, refusal to start from rows, stale generations refused, next id above every table |
| `webEngine.test.ts` | the web engine adapter: off by default, valid empty core snapshot, legacy read errors and unmigrated legacy data reject instead of opening empty, worker-per-session lifecycle, legacy browser store migration into IndexedDB, and `localApi` delegation |
| `mobileEngineOpen.test.ts` | the mobile open: legacy move before the engine opens, rejection on a failed move, fresh installs, the legacy etag, username and shared install id passed in, unique session ids across launches |
| `mobileRestorePoints.test.ts` | engine restore points on mobile: capture cadence (30 seconds after the last edit, and on leaving the foreground), account isolation, listing slots, restore (from a slot or a picked file) against the committed version |
| `databaseFile.test.ts` | picking `engine.sqlite` or `engine.sqlite.backups` on the mobile import screen: files told apart by their first bytes, each database paired with its own `-wal` file, other mixes refused, and an older build asking for an update; the reader itself is tested in `crates/lift-native/src/database_file/tests.rs` |
| `setLoggerSaveQueue.test.ts` | the set logger's save queue (`mobile/src/setLogger/saveQueue.ts`): one `log_set` for a fast double tap, failures scoped to their tap, PR previews counting only unwritten earlier taps |
| `importIdFloor.test.ts` | new custom exercises from CSV and JSON imports (top-level `custom_exercises` and ones a JSON workout introduces), and `createExercise`, get ids above the built-in catalog and never repeat |

## Helpers (`helpers/`)

- `store.ts` — `resetStore()` to reset the singleton between tests, plus an
  in-memory `BlobStorage` (`installMemoryStorage()`) for paths that flush.
- `build.ts` — terse builders for snapshot rows (exercise/workout/set) when a
  test needs to assert on derived state directly.

## What is *not* covered

The React / React Native UI components, the native Swift/Kotlin modules and
widget extension, and the Cloudflare Worker have no
automated tests — verify those by running the app or curling the worker. Optional local FitNotes
sample DBs live in `../test_dbs/` (gitignored). The CSV fixture the suite uses
is tracked at `fixtures/fitnotes-sample.csv` (synthetic, not a personal export).
