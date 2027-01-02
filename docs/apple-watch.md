# Apple Watch app

See today's workout, log sets, pick an exercise and run the rest timer from the
watch. A circle on the watch face shows the time since the last set, today's
set count, or the LIFT mark.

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
- iOS can receive a set while the phone app is closed without running its
  JavaScript. The set is then stored on the phone and saved the next time the
  app opens.

## Limits

- iOS does not let an app start a Live Activity in the background, so a set from
  the watch may not show one on the phone. The watch has its own timer.
- Apple limits how often the phone may wake the watch face circle, to about 50
  times a day. Sets logged on the watch do not count toward it.
- Changing the theme shows on the watch right away. The phone needs a restart.
- Editing and deleting sets, notes and history stay on the phone.
