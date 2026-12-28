---
name: receiving-code-review
description: Use when acting on code review feedback (from the user, a review tool, or an external reviewer on a PR), especially when a suggestion seems unclear or questionable for this codebase.
---

# Code Review Reception

Review feedback is a set of suggestions to evaluate against the codebase, not a list of orders. The goal is the right code, so check each item before changing anything, and say so plainly when a suggestion is wrong.

## Working through feedback

1. Read all of it first. Items are often related, and implementing some before understanding the rest can produce changes that later have to be undone.
2. If any item is unclear, ask about it before implementing the others, and say which items you did understand.
3. For each item, check it against the code: is it correct for this codebase, does it break something, is there a reason the current code is the way it is (`CLAUDE.md` documents many deliberate choices, such as the 30-second flush debounce, `expo-file-system/legacy`, and pinned dependency versions), and does it hold on both web and mobile?
4. Implement in a sensible order (breakages and security first, then simple fixes, then larger changes) and run the relevant checks (`check-builds`) after each meaningful change.

## Feedback from the user

The user decides direction. Implement their feedback once you understand it; ask if the scope is unclear. If it conflicts with something they decided earlier, point out the conflict rather than silently picking one.

## Feedback from reviewers and tools

Be skeptical but check carefully. Push back, with the technical reason, when a suggestion:
- breaks existing behavior or contradicts a documented decision,
- adds a feature nothing uses (grep for callers first; suggest removing unused code instead of "implementing it properly"),
- is wrong for this stack or platform,
- conflicts with a decision the user made. In that case raise it with the user before acting.

If you cannot verify a suggestion, say what you would need in order to verify it and ask how to proceed.

## Responding

Keep responses about the code. When feedback is right, state what changed and where ("Fixed: `<file>:<line>` now re-checks the account after the await"), or just make the change. Effusive agreement adds nothing and can hide whether you actually checked. When you pushed back and turn out to be wrong, say what you found and move on.

When replying to inline review comments on GitHub, reply in the comment thread (`gh api repos/{owner}/{repo}/pulls/{pr}/comments/{id}/replies`), not as a top-level PR comment.
