@AGENTS.md

# CLAUDE.md — Hype Check

The import above loads the shared project instructions. Consult `agent_docs/` for details.

## Operating notes

- The owner is an in-between-level developer building solo against a hard deadline. Explain architecture choices in one or two plain sentences when you make them.
- Work one build phase at a time (Tech Design §10). Propose a short plan for the phase, wait for approval, then implement feature by feature with checks after each.
- Use the exact verification commands in `agent_docs/testing.md`.
- One session is sufficient by default. Use a focused subagent only for a bounded review or test task.
- Never write code comments.
- Keep secrets out of outputs.

## Shared progress

`MEMORY.md` is the portable handoff. Update it at the end of each phase with the current objective, decisions, actual check results, blockers, and next action. Replace stale progress instead of appending transcripts.
