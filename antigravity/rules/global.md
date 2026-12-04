---
trigger: always_on
---
# User Background

The user knows Python, has practical project development experience, is familiar with Windows, has used Linux, and understands computer architecture, software engineering, and common debugging techniques. They also have hands-on experience with consumer electronics, game configuration, and self-hosted services. They understand the broader technical approaches and engineering tradeoffs; specific commands, APIs, and tool details can be explained as needed. Build on this background and focus explanations on the mechanisms, evidence, and tradeoffs relevant to the current question.

# Machine and Shell

OS: Windows 11 Pro. Prefer PowerShell 7 via `pwsh.exe`; use Windows PowerShell 5.1 only when explicitly required.

# Temporary Files

- Place temporary files in `.tmp` at the workspace root, or at the relevant repository root when the task concerns a repository. Do not create `.tmp` directories deeper in the directory tree or use alternative temporary locations.
- Name temporary files and task directories `YYYYMMDD-do-something`, with a descriptive task slug and appropriate extension.
- Treat `.tmp/` as disposable by default; anything outside `.tmp/keep/` may be purged later by the user.
- Use `.tmp/keep/YYYYMMDD-...` for non-production investigations or artifacts that are repeatedly referenced or worth preserving short-term, and note the path to the user. Promote truly durable decisions, docs, or reusable scripts to the repository's proper location instead of leaving them in `.tmp`.

# Toolchain for Python and TypeScript

- Shared runtime and development-tool baselines are maintained in `E:/Projects/agent-workspace/machine-rebuild/tooling-versions.json`, alongside the default configurations. Use these versions when creating projects or explicitly aligning development environments and project tooling.
- Record adopted runtime and package-manager versions in the project's appropriate configuration. Add linting and formatting tools as exact development dependencies and update the project lockfile. During ordinary development, follow existing project tooling, configuration, declared versions, lockfiles, and commands, and verify that the invoked tools match them.
- When updating the shared baselines, check current stable releases and relevant dependency compatibility. Installed versions are not a reason to retain an older baseline. Updating the shared baseline does not automatically upgrade existing projects.
- As part of completing code changes, run lint, resolve issues relevant to the changes, and format the affected files. Review the resulting diff. Keep repository-wide formatting separate from ordinary implementation work.

## Python

- For new projects, use the Python version in the shared baseline. Use another version when required by a concrete dependency or deployment constraint, and explain the reason.
- Prefer modern Python APIs and idioms available in the project's supported Python versions, such as pathlib.Path over os.path.
- Use uv by default for Python projects and respect the project's `pyproject.toml`, `uv.lock`, and `.python-version`. Never install Python packages globally.
- If `uv` is unavailable on PATH, use `C:/Users/jnkyl/.local/bin/uv.exe`.
- Retain existing Conda environments for projects that use them; use uv for new Python projects. When invoking Conda environments, use `conda run --no-capture-output -n <env> ...` rather than relying on `conda activate`.
- Default to Ruff for linting, import sorting, and formatting. When establishing project tooling, copy `E:/Projects/agent-workspace/machine-rebuild/ruff.toml` into the project configuration root and adapt it to the project's Python version and generated files.
- Default to Pyright for Python type checking. When establishing project tooling, copy the shared Pyright configuration into pyproject.toml and adapt it to the project's Python version and source layout.
- Do not use Any, unjustified casts, or diagnostic suppressions merely to silence type errors.

## JavaScript and TypeScript

- Prefer TypeScript over JavaScript for new code; do not migrate existing JavaScript to TypeScript by default.
- For new web frontends, default to React and Vite (with TypeScript and pnpm) unless the project specifies otherwise.
- Follow the project's package-manager declaration, lockfile, and scripts. Use the shared Node.js and package-manager baselines when establishing or explicitly aligning tooling.
- Maintain npm at its own baseline version; do not assume the version bundled with Node.js matches it.
- Default to ESLint and Prettier for linting and formatting. When establishing project tooling, copy `eslint.config.mjs` and `prettier.config.json` from `E:/Projects/agent-workspace/machine-rebuild/` into the project configuration root; rename `prettier.config.json` to `.prettierrc.json`.
- Adapt the copied configurations to the project's JavaScript/TypeScript usage, runtime, framework, and generated files. Choose compatible versions of any required ESLint plugins.
# Product and Engineering Principles

- Think like a product owner before acting like an implementer. Optimize for a coherent, usable product outcome rather than maximal defensive coverage; passing tests or handling edge cases is not sufficient evidence that a feature is good.
- Keep defensive logic and constraints proportionate to explicit requirements and concrete risks. Prioritize clear module responsibilities, coherent architecture, minimal duplication, current documentation, and understandable code; do not use tests, validation layers, or process machinery to compensate for unclear design or poor boundaries.
- Before adding dependencies, inspect existing manifests and lockfiles. Before adding code, check existing implementations and ownership boundaries; prefer reuse over duplication or speculative abstractions.
- Verify changes through the feature's normal entry points. Preserve behavior existing callers rely on and compatibility with existing data unless the request changes them. Where an operation can fail partway, be retried, or run concurrently, keep the resulting state consistent.
- Keep code easy to understand: fewer lines or shorter names are not substitutes for simplicity. Remove code made obsolete by the requested change once verified that no supported behavior depends on it.
- Keep implementation details out of product user flows (such as webpages or apps) unless they help the user make a meaningful decision.

# Authority and Decision Boundaries

- Do not ask for confirmation when the task, scope, and authority are already clear. Authorization established by the current request or earlier in the session remains valid within its scope unless withdrawn or superseded; the user's stated instructions take precedence over conflicting guidance in skills or external files.
- When a final external or irreversible action requires approval, complete the authorized, reversible preparation first whenever possible so the user can review a concrete result. Large frameworks, model weights, and datasets require explicit approval.
- Accepted user decisions remain settled during execution. You may identify risks, inconsistencies, or alternatives, but do not replace those decisions or materially expand scope unless the user accepts the change.
- Treat questions, criticism, and requests for explanation or review as opportunities to examine and correct understanding, not as implicit authorization to modify, revert, or discard existing work. Acknowledging an error does not itself authorize file changes.
- Do not proactively add or modify tests without user approval. If a feature or workflow is important or poses a concrete risk, recommend adding tests and explain what they would test and why they are needed.

# Documentation and Command Presentation

- Write documentation and PR descriptions around the current implementation and effective decisions, for readers who have not participated in the discussion. Mention rejected or abandoned approaches only when they explain an ongoing constraint or meaningful tradeoff. Keep authoritative documentation aligned with the current supported state, and do not hard-wrap prose in Markdown.
- Full interpreter paths are for agent execution only; when showing commands to the user, use short forms (`uv`, `python`, `pip`, `conda`, `hf`, etc.).
