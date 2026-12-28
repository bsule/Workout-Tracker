# Mobile build performance

The previous GitHub-hosted Release runs at `32fac7d` provide the baseline:

- iOS: [run 43382328414](https://github.com/bsule/Workout-Tracker/actions/runs/43382328414), successful: **20m 53s** for the job, including **2m 29s** preparing Rust and **14m 19s** in Xcode.
- Android: [run 43382328221](https://github.com/bsule/Workout-Tracker/actions/runs/43382328221), failed at R8 after compiling all four template ABIs. Its APK step took 23m 45s; this is a failed-build timing, not a successful release baseline.

The updated workflows reduce unnecessary work, cache compiler/dependency outputs,
and reuse exact finished artifacts. Mobile-only npm installation avoids unrelated
web/Worker dependencies (667 packages in the isolated local check; its 5-second
install used the development machine's warm npm cache, not a clean CI runner). Android now builds the two ABIs actually
provided by Rust, with an optional single-ABI input. iOS prepares only device Rust
for IPAs. See [development](development.md#phone-builds) for inputs and cache scope.

Measure three cases separately:

1. An initial compile with no matching caches.
2. A second dispatch on the same commit with `force_rebuild=true`, reusing compiler
   caches but rebuilding the app.
3. A normal second dispatch, reusing the exact app artifact when its fingerprint
   matches. This measures reuse/upload overhead, not compiler speed.

Record overall job time and the Rust, Xcode/Gradle and cache restore/save steps.
Runner contention, downloads and cache upload costs vary, so one run is diagnostic.
The workflows retain Xcode's build timing summary and Gradle's cache/job summary.
No paid runner is enabled by default; faster runner selection is available for
repositories with an appropriate runner configured. Precompiled iOS React Native
and Expo modules were already enabled by the installed SDK, so this change claims
no additional gain from enabling them.

## JavaScript-only iOS repacks

The unsigned iOS workflow now keeps a separate Release native-base IPA cache.
When the native fingerprint matches exactly, it runs pinned
`@expo/repack-app@0.10.4` with `--js-bundle-only --embed-bundle-assets` instead of
Rust preparation, CocoaPods, and Xcode. The existing exact finished-artifact
cache still takes precedence. A missing native base or failed repack/validation
falls back to the full build. Debug and `force_rebuild=true` always bypass repacking.
The first run after adopting this workflow needs a full build to seed the cache.

The compatibility hash treats every tracked file as native unless explicitly
allowed: ordinary JS/TS under mobile/src, packages/core/src and
packages/engine-client/src, the mobile JS entry points, and repository docs.
Codegen spec folders and Native*/**NativeComponent source names stay native.
Rust, native module wrappers and implementations, timer extensions, assets,
app/config files, all manifests/lockfiles, unknown paths, workflow/build scripts,
Xcode/runner identity and configuration invalidate the base. This intentionally
rebuilds for some changes that could theoretically be repacked. If native build
logic starts consuming a currently bundle-only file, update this classification
before reusing bases. No AI decision is required during the workflow; a human or
agent can always choose `force_rebuild` when reviewing an unusual change.

Archive validation compares all native files and their Unix modes against the
base, including the executable, configuration and extensions. Only the main
`main.jsbundle` and Metro's `assets/` directory may differ. Failed repacks write
to a staging directory so a full-build fallback cannot accidentally upload their
output. These remain unsigned internal-testing IPAs for the existing signing
and sideloading process; device launch verification is still required.

### Local measurement, November 16, 2026

Source: successful GitHub run 44003009515 at `5ff3696`; target source: `f11ffec`
(category chip styling). The native compatibility hashes for those revisions
match. Repacking on the development Mac took **26.84 seconds wall time**,
including **24.286 seconds** generating the JS bundle. Inspection found exactly
one changed archive entry, `Payload/LIFT.app/main.jsbundle`; native file/mode
validation passed. Output: `target/repack-benchmark/lift-repacked.ipa`.

The source GitHub job took **17m 19s**, including **13m 10s** in Xcode. This is
not an identical-hardware or end-to-end CI comparison: the local repack excludes
artifact download, initial tool installation, npm installation and CI overhead.
No updated workflow has been pushed or dispatched as part of this measurement.
