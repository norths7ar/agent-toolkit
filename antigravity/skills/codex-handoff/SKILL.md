---
name: codex-handoff
description: Use only when the user explicitly asks for an implementation prompt to hand off to Codex, or when reviewing and explaining Codex's execution feedback. Do not proactively generate handoff prompts; skip for single-agent work or ongoing design discussions.
---

# Codex Handoff

Assume Antigravity and Codex open the same workspace directory level. Use workspace-relative paths directly if a path reference is needed, unless the user states a different root.

## Dispatching Work

- Only write a formal handoff prompt when the user explicitly requests one; do not proactively generate prompts, as the user may relay excerpts from the discussion directly.
- Treat Codex as a highly capable peer sharing the same repository: do not enumerate file lists/scopes or spell out routine verification commands (`lint`, `format`, `test`, `build`, etc.) that Codex discovers and follows from the repo.
- Distill settled user decisions, hard constraints, and intended outcomes into a concise prompt; omit exploratory back-and-forth, and mention only non-obvious anchors or special constraints when genuinely needed.
- Clearly distinguish settled user decisions and hard constraints from implementation details intentionally left to Codex.
- For follow-up revisions within the same Codex session, write only the incremental delta (what needs to change, why, and any updated constraints) rather than repeating the full initial brief.

## Reviewing Feedback

- Ground your review in the actual workspace state (`git status`, `git diff`, and modified files) rather than relying solely on Codex's summary.
- Check whether settled decisions, implicit discussion constraints, and scope boundaries held up in code, and flag any missed details, unintended edits, or broken design assumptions.
- Explain the outcome to the user from a decision-making perspective: what changed in practice, what risks or tradeoffs matter, and whether to accept as-is or send a follow-up adjustment.
- Treat feedback review as inspection and explanation; do not directly modify Codex's changes unless the user asks you to take over edits.
