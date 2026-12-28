---
name: writing-feature-docs
description: Use when documenting a feature, module, subsystem, or flow in this repo: writing a markdown doc that explains how something works for other engineers. Covers what to include, the default structure (summary and key takeaways first, improvements last), and how to research the feature before writing.
---

# Writing Feature Documentation

A feature doc explains how one feature actually works to an engineer who has never seen it. Document the real behavior in the code, not the intended design and not a sales pitch. If the doc disagrees with the code, the doc is wrong.

Read the code first and write second. Every claim should be traceable to a file, cited as `path:line`, so readers can verify it and dig further.

## Structure

The default shape puts what a hurried reader needs at the top and the follow-up work at the bottom. Adapt it when a feature needs something different, but keep the summary first.

1. **Summary and Key Takeaways.** A reader should learn what the feature does and its most important facts in under a minute.
   - Summary: two to five sentences. What it is, who uses it, what problem it solves.
   - Key Takeaways: three to seven bullets a reader must remember even if they read nothing else: the entry point, where the data lives, a critical gotcha, a non-obvious constraint.
   - Write this section last, once the body exists, but place it first.
2. **How it works.** The bulk of the doc. Cover what applies:
   - **Entry points:** screens, routes, hooks or commands that trigger the feature, with `file:line`.
   - **Data flow:** one full action traced end to end. In this repo that usually means UI → `localApi` (web TypeScript store) or `WorkoutApi` / `EngineDataApi` (Rust engine on mobile, and on web when enabled) → mutation and PR recompute → persistence (crash log and snapshot flush, or SQLite) → sync, if it matters.
   - **Data model:** the `Snapshot` tables or engine types involved, and whether a schema version or migration is part of the story.
   - **Key logic and rules:** validation, edge cases, units (metric canonical), dates, per-account storage, anything non-obvious.
   - **Platform differences:** what differs between web and mobile, and which is the reference (mobile).
   - **Dependencies:** other modules, native modules, the Worker, settings keys.
   - **Example:** a concrete walkthrough or payload. One good example beats three vague ones.

   Use tables for reference material, numbered lists for sequences, and short prose for the "why".
3. **What Can Be Improved.** Rough edges noticed while reading the code: limitations, tech debt, performance concerns, missing tests or error handling, open questions. Be specific and cite `file:line`: "`<file>:<line>` rebuilds the history on every render, memoize it" is actionable, "could be cleaner" is not. If the feature is solid, say so and list smaller nice-to-haves rather than inventing problems.

## Researching

1. Find the feature's surface: grep for its name and follow imports through screens, `packages/core`, `packages/engine-client` and `crates/` as needed. `CLAUDE.md` gives the map.
2. Trace one end-to-end path through the actual implementation, noting `file:line` as you go.
3. Write the body, then the summary, then the improvements.
4. Reread the doc against the code and drop any claim you cannot point to a line for.

## Style

- Plain, factual engineering language; no "powerful" or "seamless".
- No em dashes; use a colon, comma, parentheses or two sentences (the user's preference for all prose in this repo).

## Where to save

`docs/features/<feature-name>.md` (kebab-case) unless the user says otherwise.
