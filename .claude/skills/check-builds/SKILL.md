---
name: check-builds
description: Run the test, type, lint and build checks for this monorepo and fix what breaks. Use after changing code in packages/core, packages/engine-client, crates, frontend, mobile or cloudflare, and before reporting the work as done.
---

# Build & Type Checker (Workout-Tracker monorepo)

The automated safety net is a root **Vitest** suite (covering `@lift/core`, `@lift/engine-client`, pure logic in `mobile/src` and the Worker's sync write rule), the Rust crates' `cargo test` suites, and per-workspace type/lint/build checks. The React/React Native UI and the rest of the Worker have no tests, so for those the type/lint/build checks are all the automation there is. The commands differ per workspace and are easy to get wrong. Run the right ones for what you touched, fix failures, and re-run until clean.

## Tests (root)

```bash
npm test            # vitest run: the whole suite; fast
npx vitest run tests/<suite>.test.ts   # one suite
```

Run this whenever you touch `packages/core`, `packages/engine-client`, `cloudflare/src/sync/ownWrite.ts`, or a `mobile/src` file a suite imports (`tests/README.md` lists every suite). It is the main behavioral check in the repo, so type-checking alone does not replace it.

## Per-workspace checks

Run from inside each folder (or with `npm --workspace <pkg> run <script>` from root).

### frontend (`lift-client`)
There is **no `typecheck` npm script**, so run tsc directly.
```bash
cd frontend && npx tsc --noEmit     # type check
cd frontend && npm run lint         # eslint (the only configured lint)
cd frontend && npm run build        # next build; slowest, run once types and lint pass
```

### mobile (`lift-mobile`)
```bash
cd mobile && npm run typecheck      # tsc --noEmit
```
There is no JS build to run locally; native builds go through GitHub Actions (`npm run ipa:gh`, `npm run apk:gh`) and are out of scope for a routine check.

### Apple Watch targets (`mobile/targets/watch`, `mobile/targets/watch-widget`)
```bash
node scripts/ci/check-watch.mjs     # compiles both against the watchOS SDK; needs Xcode
```
CI runs the same script. It catches Swift errors only: layout, animation, the Crown and signing still need the watch.

### cloudflare (worker)
```bash
cd cloudflare && npm run typecheck  # tsc --noEmit
```
`npm run deploy` is not a build check: it deploys to production (and is denied in `.claude/settings.json`).

### packages/core (`@lift/core`)
Has no scripts of its own. It is type-checked transitively when `frontend` or `mobile` type-check (both import it). To check it alone:
```bash
cd packages/core && npx tsc --noEmit -p tsconfig.json
```

### packages/engine-client (`@lift/engine-client`)
```bash
npm --workspace @lift/engine-client run typecheck
```

### Rust crates (`crates/`)
These are the same checks CI runs (`.github/workflows/test.yml`). The toolchain is pinned in `rust-toolchain.toml`.
```bash
cargo fmt --all --check
cargo test --workspace --locked
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo check -p lift-domain -p lift-codec -p lift-engine -p lift-wasm --locked --target wasm32-unknown-unknown
```
If you changed types in `lift-domain`, regenerate the TypeScript contracts and commit the result with the change; CI fails when they drift:
```bash
cargo run -p lift-domain --features typescript --bin lift-typescript -- packages/engine-client/src/generated
```

## Which checks to run

Only run checks for what you changed:
- `packages/core` → `npm test`, then frontend `tsc` and mobile typecheck (both consume it).
- `packages/engine-client` → `npm test`, engine-client typecheck, then frontend `tsc` and mobile typecheck.
- `crates/` → the Rust checks above, plus `npm test` if the change affects what the client sees.
- `frontend` → frontend `tsc` + `lint` (+ `build` for a final pass).
- `mobile` → mobile typecheck, plus `npm test` if a suite imports the changed file (`grep -rl "mobile/src/<path>" tests/`).
- `mobile/targets/watch`, `mobile/targets/watch-widget` or `mobile/targets/rest-timer/LiftMark.swift` → the watch compile check, plus `npx vitest run tests/watchTargets.test.ts`.
- `cloudflare` → cloudflare typecheck (and `npm test` for `src/sync/`).

## Fix loop

Fix what is clearly fixable (type errors, unused imports, bad import paths, missing exports, lint issues), re-run the failing command, and repeat until clean or only something that needs the user remains.

## Reporting

The user reads the report to decide what to test and whether to commit, so each claim should rest on a command that was run against the final code, not an earlier run:

| Claim | Backed by |
|-------|-----------|
| Tests pass | `npm test` / `cargo test` output with zero failures |
| Types or lint clean | that workspace's command, exit 0 (a passing lint says nothing about types) |
| Bug fixed | the original symptom checked again, or a regression test seen failing before the fix and passing after |
| A subagent's work is done | the diff itself, not the subagent's summary |
| UI or Worker change works | not provable by these checks: say what the user should try (mobile on their phone, web in the browser, worker with the curls in `cloudflare/README.md`) |

Report which checks ran, what failed and what you fixed, and anything still failing or still needing a manual check. If a check was skipped, say so.
