---
name: writing-plans
description: Use when you have an agreed design or clear requirements for a multi-step change and want a written implementation plan before touching code, either for yourself or for someone (or a subagent) executing it later.
---

# Writing Plans

A plan should let someone with no context on this codebase carry out the change correctly: which files to touch and why, what each step changes, how to check it, and where the repo's traps are. Write it for a capable engineer who does not know this repo's conventions.

Save plans to `docs/plans/YYYY-MM-DD-<feature-name>.md` unless the user prefers another location. Do not commit the plan or the work unless the user asks; they review and commit themselves, in a few commits on one branch.

## Scope

If the work covers several independent subsystems, suggest one plan per subsystem. Each plan should leave the app working and checkable on its own.

## Start with the file map

Before listing tasks, list the files to create or modify and what each is responsible for. This is where decomposition gets decided:

- Each file should have one clear responsibility. Files that change together live together.
- Follow the repo's layout: shared logic in `packages/core` (mobile is the reference behavior, web matches it), engine-side work in `crates/` plus `packages/engine-client`, platform parts (animation, theme, native modules, storage) in the client.
- If a file you need to change has grown unwieldy, a targeted split is reasonable; do not restructure unrelated code.

## Header

A short header helps whoever picks the plan up:

```markdown
# [Feature Name] Implementation Plan

**Goal:** one sentence on what this builds.
**Approach:** two or three sentences on the architecture.
**Touches:** workspaces and crates involved, and any schema, sync or migration impact.
```

## Tasks

Break the work into tasks that each produce a self-contained change. For each task give:

- **Files:** exact paths (with line ranges for modifications where it helps).
- **Steps:** what to change, with the actual code for anything non-obvious (new types, signatures, migration branches, tricky logic). Use `- [ ]` checkboxes so progress can be tracked.
- **Test:** for logic the Vitest or cargo suites can cover, the test to add first and the command to run, for example `npx vitest run tests/prs.test.ts`. For UI or Worker changes, what to try by hand instead.
- **Check:** the commands from `check-builds` that apply to this task.

Call out the repo's recurring traps where a task touches them: a `Snapshot` shape change needs a `SCHEMA_VERSION` bump and a `migrate()` branch; any path that changes sets must recompute PR flags; no `await` between a `localApi` mutation and navigation; metric units are canonical.

## No placeholders

Whoever executes the plan may read tasks out of order or without you there to ask, so each step should stand on its own. Watch for:
- "TBD", "TODO", "fill in details", "handle edge cases" without saying which.
- "Write tests for the above" without saying what the tests check.
- "Similar to Task N" (repeat what is needed).
- Types, functions or methods used in one task and never defined in any task.

## Review against the spec

Before handing the plan over, check it against the spec or requirements: every requirement maps to a task, there are no placeholders left, and names and signatures are consistent between tasks (a `clearLayers()` in Task 3 and `clearFullLayers()` in Task 7 is a bug). Fix what you find in place.

## Handing off

Tell the user where the plan is and offer to execute it. Executing inline is usually best. Delegating individual tasks pays off only when they are independent and would flood this session's context; the `using-subagents` skill covers that call. Either way, run the checks yourself at the end.
