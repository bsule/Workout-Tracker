---
name: systematic-debugging
description: Use when a bug, test failure, build failure or unexpected behavior is not obvious, when a first fix did not work, or when the cause spans several components (client, engine, worker, CI).
---

# Systematic Debugging

Find the cause before changing code. A fix aimed at a symptom tends to leave the real bug in place and add a second one, and in this repo a wrong fix can mean lost workout data or stale PR flags on a user's device. When the cause is already clear from the error, fix it; the techniques below are for when it is not.

## Finding the cause

- **Read the error fully.** Stack traces, file paths, line numbers and warnings often name the problem outright.
- **Reproduce it.** Know the exact steps and whether it happens every time. If it cannot be reproduced, gather more data rather than guessing.
- **Check what changed.** `git diff`, recent commits, dependency bumps (see the Expo and React pinning notes in `CLAUDE.md`), config and environment.
- **Instrument boundaries in multi-part systems.** When data passes through several layers (UI → `WorkoutApi` → native module → Rust engine → SQLite; or a CI workflow → build script → signing), log what enters and leaves each layer and run once. The log shows which layer breaks, and you investigate only that one. For example:

  ```bash
  # Workflow: is the secret there?
  echo "IDENTITY: ${IDENTITY:+SET}${IDENTITY:-UNSET}"
  # Build script: did it reach the environment?
  env | grep IDENTITY || echo "IDENTITY not in environment"
  # Signing: what does the keychain see?
  security find-identity -v
  ```

- **Trace bad values backward.** When an error appears deep in a call stack, follow the bad value up to where it was created and fix it there. `root-cause-tracing.md` in this folder has the full technique.
- **Compare with working code.** Find a similar path that works (the other client, the TypeScript store versus the Rust engine, an older commit) and list the differences, including ones that seem too small to matter.

## Testing a hypothesis

State it specifically ("the PR flag is stale because the replay path skips `recomputePrsForWe`"), then make the smallest change that would confirm or refute it, one variable at a time. If it is wrong, form a new hypothesis from what you learned instead of stacking another change on top.

If you do not understand something, say so and investigate or ask; a fix built on a guess is hard to undo later.

## Fixing it

- Capture the bug in a failing test first when the code is covered by the Vitest or cargo suites (see `test-driven-development`). For UI bugs, write down the exact reproduction steps so the user can confirm on device.
- Make one change that addresses the cause. Leave unrelated cleanups for later.
- Confirm the original symptom is gone and the relevant checks still pass (`check-builds`).

## When fixes keep failing

If about three attempted fixes have each failed, or each one exposes a new problem somewhere else, the design itself is probably the issue (shared state, coupling, a wrong assumption about ownership of data). Stop patching, explain what you have found, and discuss the direction with the user before trying again.

## When there is no single cause

Some problems are environmental or timing-dependent (iOS suspending the app mid-request, a browser dropping a lock). After investigating, handle them explicitly (retry, timeout, clear error message), document what you ruled out, and add logging that would catch the next occurrence.

## Supporting techniques in this folder

- `root-cause-tracing.md`: trace a bad value backward through the call stack.
- `defense-in-depth.md`: add validation at several layers once the cause is known.
- `condition-based-waiting.md`: replace arbitrary sleeps in tests with condition polling.
- `find-polluter.sh`: bisect the test files to find the one that creates an unwanted file or directory.
