# Apple Watch app

See today's workout, log sets, pick an exercise and run the rest timer from the
watch. A circle on the watch face shows the time since the last set, or the
LIFT mark when no rest is running.

## Install it with a free Apple ID

Apps signed this way stop opening after 7 days. Run them from Xcode again to
renew. Before the first install, use **Sync now** in the phone app: the Xcode
build can install as a separate, empty app, and signing in there pulls your
data.

1. On the iPhone and the watch, turn on Settings > Privacy & Security >
   Developer Mode. The switch may only appear after Xcode has seen the device.
2. From the repo root, build the Rust engine for iOS, then generate the project:
   ```bash
   node scripts/engine/prepare-native.mjs ios
   cd mobile && npx expo prebuild --platform ios --clean
   open ios/LIFT.xcworkspace
   ```
   Prebuild replaces `mobile/ios` and rewrites the `ios` and `android` scripts
   in `mobile/package.json`; undo that second change.
3. In Xcode > Settings > Accounts, add your Apple ID.
4. Under Signing & Capabilities, choose your Personal Team for all four
   targets: LIFT, RestTimerWidget, LiftWatch and LiftWatchWidget. If Xcode says
   the identifier is taken, change `ios.bundleIdentifier` in `mobile/app.json`
   and prebuild again. The other identifiers and the App Group follow it.
5. Plug in the iPhone, choose the LIFT scheme and your iPhone, set the scheme's
   build configuration to Release (so it runs without the dev server), and Run.
6. If the watch app does not appear by itself, install LIFT from the Watch app
   on the iPhone, or run the LiftWatch scheme with the watch as destination.
7. To add the circle: hold the watch face, Edit, Complications, LIFT.

## Using it

- Add exercise has a search over every exercise, and each category has one over
  its own. Both work without the phone.
- Swipe a logged set left for Edit and Delete.
- Tap Last Time under the form for the last session and the top weights.

## How it works

| Piece | Where |
|-------|-------|
| Watch screens, offline queue | `mobile/targets/watch` |
| Watch face circle | `mobile/targets/watch-widget` |
| Connection on the phone | `mobile/modules/watch-link` |
| What is sent, and saving what comes back | `mobile/src/watch` |

- The phone sends one state: the day, the exercise library, the timer, the unit,
  and the theme and category colors chosen in the app.
- A set goes on the watch's own queue first and shows at once. It leaves the
  queue when a later state says the phone saved it. Resends are harmless: the
  phone recognises a set by its tap time.
- A tap sends only what is new. Opening the watch app, or the phone coming back in
  reach, sends again what is not confirmed. At most 100 entries are out at a time
  (`Outbox` in `PhoneState.swift`), because the phone names only the last 200 it
  saved. With more waiting, the rest follow as the phone confirms.
- The phone often confirms in a moment, so the "waiting for your iPhone" note and
  the dimmed set only show after 10 seconds without an answer.
- An edit or a delete names its set by that tap time. If it reaches the phone
  before the set does, it waits for the set, for up to a day.
- iOS can receive a set while the phone app is closed without running its
  JavaScript. The set is then stored on the phone and saved the next time the
  app opens.

- The logger is a `List`, which shows a row arriving, leaving or resizing in one
  frame, whatever its transition. `LoggerScreen.swift` animates only opacity and
  offset, and changes the rows while that change cannot be seen.

## Limits

- iOS does not let an app start a Live Activity in the background, so a set from
  the watch may not show one on the phone. The watch has its own timer.
- Apple limits how often the phone may wake the watch face circle, to about 50
  times a day. Sets logged on the watch do not count toward it.
- Changing the theme shows on the watch right away. The phone needs a restart.
- Notes, planned sets and older sessions are changed on the phone. The watch edits
  and deletes only logged sets of the day it shows.
