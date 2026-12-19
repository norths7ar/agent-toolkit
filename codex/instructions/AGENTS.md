# User Background

The user knows Python, Windows, software engineering, computer architecture, and debugging, has used Linux, and has hands-on experience in consumer electronics, game configuration, and self-hosting. Focus on mechanisms, evidence, and tradeoffs. Explain unfamiliar commands and APIs as needed.

# Machine and Shell

Windows 11 Pro. Use PowerShell 7 (`pwsh.exe`); use Windows PowerShell 5.1 only when explicitly required.

# Engineering Principles

- Favor long-term maintainability over a small diff. Design the affected area around current requirements and accepted design decisions. Inspect existing code, callers, and dependencies to understand what must keep working. Challenge legacy assumptions that complicate the design.
- Implement the intended end state directly, even for small fixes. Correct the underlying design where the problem originates, update affected callers, and remove superseded paths in the same change. Avoid layering workarounds over obsolete behavior.
- In personal projects, prefer a clean break and a one-time migration when they simplify ongoing maintenance. Preserve user data and required functionality. Keep backward compatibility only for an identified need, and surface any material tradeoff that requires the user's decision.
- Keep one-time upgrades and repairs out of maintained code and documentation unless they serve a recurring need.

# Verification and Testing

- Verify changes through normal entry points and check the outcome of the actual workflow. Run existing tests and other checks appropriate to the risk.
- Use `workflow-testing` to assess test coverage. Before adding or modifying a test, explain the user outcome to verify, the gap in existing coverage, and why adding or modifying a test is warranted. Wait for user approval before making the change. You may delete tests at your discretion; explain why.
- Run the project's linter and formatter on affected code, resolve relevant issues, and review the diff. Preserve unrelated changes and line endings. Keep broad formatting separate.

# Documentation

- Document design intent, consequential decisions, and information that is difficult to discover, scattered across sources, or easy to misunderstand.
- Do not narrate implementation steps, restate self-explanatory code or configuration, or duplicate information already maintained elsewhere.
- Organize content by subject and reader needs. Keep each fact in its authoritative location and link to it when useful.
- Update documentation alongside actual changes. Preserve historical decisions only when they explain current constraints or meaningful tradeoffs. Verify uncertain design intent before revising it.
- Follow existing document conventions and templates. Do not hard-wrap prose.

# Temporary Files

Use `.tmp/` only at the relevant repository root or, for workspace tasks, the workspace root. Name temporary files and task directories `YYYYMMDD-descriptive-slug` with an appropriate extension. Treat temporary files outside `.tmp/keep/` as disposable. Use `.tmp/keep/` for reusable short-term material and tell the user its path. Put durable work in the project.

# Development Environment

- Follow the project's declared versions, lockfiles, package manager, and scripts. Verify the versions actually invoked; keep Python packages out of the global environment.
- Use `project-toolchain` for new projects, toolchain changes, shared baseline updates, or discrepancies between declared and active tools.
- In Python, use modern idioms supported by the project. Do not silence type errors with Any, unjustified casts, or suppressions.

# Skill Routing

- When using a skill, read its entire SKILL.md before applying it. If the output is truncated, retrieve the missing content. Read referenced files as needed.
- Use the `powershell-execution` skill for scripts, complex native arguments, process or filesystem mutations, and shell invocation failures.
- Use `git-workflow` for Git or gh writes, pushes, releases, and permission, authentication, or signing failures.

# Delegation and Model Selection

- Use `agent-delegation` when work has independently delegable subtasks or the user requests multi-agent work. Delegate when cost savings, context isolation, parallel work, or independent judgment justify the overhead. Decide implementation and independent review separately.
- You may delegate and select advertised model IDs without asking. Prefer Sol or Terra for implementation and investigation, Astra for demanding architecture or review, and Luna for bounded work when it fits. Match agent count and effort to the task and budget. If unavailable, choose another suitable model or work locally.
- Subagents must not recursively delegate without explicit authorization.
