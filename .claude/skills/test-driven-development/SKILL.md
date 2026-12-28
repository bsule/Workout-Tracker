---
name: test-driven-development
description: Use when changing logic that the Vitest suite covers or could cover (packages/core, packages/engine-client, mobile/src helpers, cloudflare/src/sync/ownWrite.ts) and you want a test to prove the change, especially for bug fixes in that code.
---

# Test-Driven Development

Write the test first and watch it fail before writing the fix or feature. The reason is narrow and practical: a test you have only ever seen pass might not test anything. Seeing it fail for the expected reason (feature missing, bug present), and then pass after your change, is what shows the test and the change are both real.

## When it fits in this repo

It fits well for:
- Bug fixes in `packages/core`, `packages/engine-client`, or a `mobile/src` file that a suite imports. Reproduce the bug as a failing test, then fix it. The test stays as the regression guard.
- New pure logic: store mutations, PR computation, importers and exporters, units, dates, formatting, rest-timer plans, sync rules.
- Logic being lifted out of a mobile screen into core (`CLAUDE.md` asks to pin its behavior in a test).

It does not fit, or needs a different check:
- React and React Native UI and most of the Worker have no test harness. Verify those by running the app (the user tests mobile on their phone) or by curling the worker.
- Rust crates have their own `cargo test` suites under `crates/*/tests`; the same red-then-green idea applies there.
- Exploratory spikes, config and generated code. If a spike turns into the real implementation, add the tests that pin its behavior before calling it done.

## The cycle

1. **Red.** Write one small test for one behavior, with a name that says what should happen. Run it: `npx vitest run tests/<suite>.test.ts`. Confirm it fails, and that it fails because the behavior is missing, not because of a typo or a broken import.
2. **Green.** Write the simplest code that makes it pass. Run the suite again and confirm nothing else broke (`npm test` runs everything and is fast).
3. **Refactor.** Clean up names and duplication while staying green.

If a test passes the first time you run it, it is testing behavior that already exists. Change the test until it fails for the right reason.

When code already exists without a test (for example a fix written while investigating), you can still get the same proof: add the test, revert the fix and watch it fail, then restore the fix and watch it pass.

## Writing good tests here

- Test real behavior through the public `exports` subpaths of `@lift/core` and `@lift/engine-client`, the way the existing suites do. Prefer real code over mocks; mock only at real boundaries (`fetch`, storage, native modules).
- The store is a module-level singleton. Call `resetStore()` from `tests/helpers/store.ts` in `beforeEach`, and use `installMemoryStorage()` when the path under test flushes. `tests/helpers/build.ts` has row builders (`blankSnapshot`, `exercise`, `workout`, `we`, `set`).
- Any path that adds, edits or removes sets must leave `is_pr` / `is_position_pr` correct, so assert on those flags when the change touches sets.
- Snapshot shape changes need a `tests/blob.test.ts` case for the new migration branch.
- Add a new suite to the list in `tests/README.md`.

`testing-anti-patterns.md` in this folder covers mock misuse and test-only production methods; read it when a test needs mocks.

## When a test is hard to write

A test that needs many mocks or a huge setup usually means the code is too coupled. Consider moving the logic into a pure function (the repo's pattern: `prs.ts`, `records.ts`, `@lift/core/setLogger`) and testing that.
