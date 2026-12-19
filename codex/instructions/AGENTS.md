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
- Obtain user approval before adding or modifying tests. Explain the concrete risk and what the proposed tests would verify.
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

- Follow existing project versions, lockfiles, package managers, tooling, and scripts. Verify the versions actually invoked.
- For new projects or explicit alignment, use `E:/Projects/agent-workspace/machine-rebuild/tooling-versions.json` and adjacent configs. Record runtime and package manager versions, pin lint and format dependencies exactly, and update lockfiles.
- When updating baselines, check stable releases and compatibility independently of installed versions. Maintain npm separately from Node.js. Leave existing projects unchanged unless requested.

## Python

- Default to uv (`C:/Users/jnkyl/.local/bin/uv.exe` if absent from PATH). Respect `pyproject.toml`, `uv.lock`, and `.python-version`. Never install Python packages globally. For existing Conda projects use `conda run --no-capture-output -n <env> ...`.
- Explain any dependency or deployment constraint requiring a different Python baseline. Use modern supported idioms. Do not silence type errors with Any, unjustified casts, or suppressions.
- For new tooling, adapt the shared `ruff.toml` for linting, imports, and formatting, and the shared Pyright settings in `pyproject.toml` for the project's Python version and paths.

## JavaScript and TypeScript

- Prefer TypeScript for new code. Leave existing JavaScript in place unless migration is requested. Default new web frontends to React, Vite, TypeScript, and pnpm.
- For new tooling, adapt the shared `eslint.config.mjs` and `prettier.config.json` (as `.prettierrc.json`) to the runtime, framework, and generated files. Use compatible plugins.

# Skill Routing

- Use the `powershell` skill for scripts, complex native arguments, process or filesystem mutations, and shell invocation failures.
- Use `git-workflow` for Git or gh writes, pushes, releases, and permission, authentication, or signing failures.

# Delegation and Model Selection

- Use `delegation` when work has independently delegable subtasks or the user requests multi-agent work. Delegate when cost savings, context isolation, parallel work, or independent judgment justify the overhead. Decide implementation and independent review separately.
- You may delegate and select advertised model IDs without asking. Prefer Sol or Terra for implementation and investigation, Astra for demanding architecture or review, and Luna for bounded work when it fits. Match agent count and effort to the task and budget. If unavailable, choose another suitable model or work locally.
- Subagents must not recursively delegate without explicit authorization.
