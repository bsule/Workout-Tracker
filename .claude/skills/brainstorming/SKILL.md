---
name: brainstorming
description: Use when the user wants to design a new feature or a behavior change that still has open questions (what exactly to build, which approach to take) before any code is written. Not needed for bug fixes, small changes, or work the user has already specified.
---

# Brainstorming Ideas Into Designs

The goal is a design the user has agreed to before implementation starts, so that the build matches what they had in mind and nobody rebuilds a feature because of an assumption that was never checked. Scale the effort to the size of the open questions: a clear request needs a sentence of confirmation at most; a new subsystem needs a real conversation.

## What a good session covers

**Context first.** Read the relevant code, `CLAUDE.md`, and recent commits before asking anything, so questions are about intent and not about facts you could have looked up. This repo has strong conventions (core logic in `packages/core`, mobile as the reference client, the Rust engine owning mobile data, schema migrations for any `Snapshot` change), and a design that ignores them will be rejected later.

**Scope.** If the request is really several independent pieces (for example "sync, sharing and a new import format"), say so early and agree on which piece to design first. Each piece gets its own design.

**Questions.** Ask about purpose, constraints and what counts as done. One question per message works best here because the user answers between sets or on their phone; multiple choice is easier to answer when the options are known.

**Approaches.** When there is a real choice, lay out two or three options with their trade-offs, lead with the one you recommend, and say why.

**The design.** Present it in sections sized to their complexity: architecture, components, data flow (including persistence, sync and schema impact), error handling, and how it will be tested or verified. Check with the user as you go rather than delivering one large block at the end.

Design for units with one clear purpose and a small interface that can be understood and tested on their own. In existing code, follow the patterns already there; include a targeted cleanup only when it serves this change.

## After the user agrees

- If the design is large or the user wants it written down, save it to `docs/specs/YYYY-MM-DD-<topic>-design.md` (see the existing spec there for the house style). Before handing it over, reread it for placeholders, contradictions, requirements that could be read two ways, and scope that should be split. Do not commit it unless the user asks; they review and commit work themselves.
- For multi-step work, the `writing-plans` skill turns the design into an implementation plan. For a small design, implement it directly.

## Visual companion

For questions that are easier to answer by looking (layouts, mockups, side-by-side visual options), there is a browser-based companion. Offer it once when visual questions are coming, mention that it opens a local URL and costs extra tokens, and keep using the terminal for anything that is really a text question (requirements, trade-offs, scope). If the user accepts, read `.claude/skills/brainstorming/visual-companion.md` for how to run it.
