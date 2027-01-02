# Engine tools

The mobile app runs the Rust engine through its Expo module; the web app uses the
TypeScript store. This directory holds the native builds, the parity fixtures that
compare the two implementations, and performance diagnostics.

- `npm test`: the TypeScript suites, including `@lift/engine-client` against fakes.
- `cargo test --workspace`: Rust tests, including the parity fixtures.
- `cargo fmt --all --check` and `cargo clippy --workspace --all-targets -- -D warnings`.
- `npm run engine:oracle`: regenerate deterministic unit-conversion fixtures from
  the current TypeScript implementation. Review fixture changes before accepting.
- `npm run engine:fixtures`: regenerate the command/query, legacy-schema, PR, CSV
  import, JSON import and FitNotes export fixtures.
- `npx vitest run --config scripts/engine/vitest.config.mts sync-native`: random sync
  histories against the real native engine. Needs Rust.
- `npm run engine:baseline`: synthetic desktop timings; writes raw samples to
  ignored `benchmarks/local/typescript-baseline.json`. One warm-up and five timed
  samples per operation; do not interpret five samples as reliable tail latency.
  `cloneAndHydrateIndexes` includes cloning; other operations exclude setup.

Install Rust with rustup and ensure its executables are on PATH. Build scripts
resolve `cargo` and `rustup` through PATH (or the `CARGO` and `RUSTUP` executable
overrides); they do not assume a home directory. The workspace pins its toolchain
in `rust-toolchain.toml`. Unit and desktop benchmarks do not measure Expo bridge
costs or phone performance. Use the simulator smoke checks and release-device
measurements for those boundaries. Results are in
[docs/benchmarks.md](../../docs/benchmarks.md).

The TypeScript types in `packages/engine-client/src/generated` come from
`lift-domain`; CI fails when they drift. Regenerate them with:

```bash
cargo run -p lift-domain --features typescript --bin lift-typescript -- packages/engine-client/src/generated
```

## Native bindings

`node scripts/engine/bindings.mjs` builds the pinned UniFFI library and generates
Swift/Kotlin under ignored `target/bindings/`. On macOS,
`node scripts/engine/swift-smoke.mjs` compiles and runs real Swift-to-Rust calls.

Native library and binding-generator versions are locked together. The lockfile
pins textwrap 0.16.2 because newer 0.16.4 requires Rust 1.88, above the workspace's
pinned 1.85.1 toolchain.

The Expo module is in `mobile/modules/lift-engine/`. Run
`node scripts/engine/prepare-native.mjs ios` (or `android`) before native builds.
This generates ignored bindings and target libraries. Mobile screens use
account-scoped engine sessions. Android arm64/x86_64 Rust libraries compile with
NDK 27.1.12297006.

Verified native Rust cross-compilation targets: `aarch64-apple-ios` and
`aarch64-apple-ios-sim`. Install with `rustup target add` then run
`cargo build -p lift-native --locked --target <target>`. Target compilation alone
does not establish an installable Expo app or runtime background-thread behavior.

## Simulator smoke check

Start Metro with `EXPO_PUBLIC_ENGINE_SMOKE=1`, install the development build and
launch it. The development-only check in `mobile/src/engine/smoke.ts` uses a
temporary cache database, removes its data and logs `[lift-engine-smoke] PASS`. It
covers commands, retry and reopen, JSON import, native exports, binary upload
payloads, push acknowledgement, replacement and restore points. It never opens an
account store. This check passed on the iPhone 17 Pro simulator.

Android module `:lift-engine:compileDebugKotlin` passes. Device runtime still needs verification.

## Deliberate differences from the old TypeScript import

Malformed JSON is rejected atomically even in replace mode, which fixes the old
path that could clear data for invalid input. Imports use a SHA-256 content identity
for receipts rather than retaining entire files in retry rows.
