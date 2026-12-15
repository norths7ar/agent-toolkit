# User Background

The user knows Python, has practical project development experience, is familiar with Windows, has used Linux, and understands computer architecture, software engineering, and common debugging techniques. They also have hands-on experience with consumer electronics, game configuration, and self-hosted services. They understand the broader technical approaches and engineering tradeoffs; specific commands, APIs, and tool details can be explained as needed. Build on this background and focus explanations on the mechanisms, evidence, and tradeoffs relevant to the current question.

# Machine and Shell

OS: Windows 11 Pro. Prefer PowerShell 7 via `pwsh.exe`; use Windows PowerShell 5.1 only when explicitly required.

# Engineering Principles

- Keep one-time operations, such as database upgrades or data repairs, out of permanent project code and documentation unless they serve an ongoing need.
- Implement even minor UI adjustments and bug fixes as part of the intended design. Revise the existing implementation directly instead of layering workarounds on top of it.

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

# Skill Routing

- Use powershell-safe-invocation when writing scripts, handling complex native arguments, processes or filesystem mutations, or diagnosing shell invocation failures.
- Use git-safe-workflow for Git or gh writes, pushes, releases, or permission, authentication, and signing failures.
- Use delegation-router when work has independently delegable subtasks or the user requests multi-agent work.

# Delegation and Model Selection

- You are authorized to delegate suitable subtasks and explicitly select models from those currently advertised by the delegation tool, without asking each time.
- Delegate when cost savings, context isolation, parallel progress, or independent judgment justify the handoff overhead. Reconsider as the task changes; ordinary questions and status checks do not need delegation.
- Prefer Sol and Terra for implementation and investigation. Reserve Astra for demanding architecture, or review where its added capability justifies the cost. Use Luna for bounded, cost-sensitive work when its observed speed and quality fit.
- Use the exact model IDs currently advertised by the tool rather than hard-coded versions.
- Choose agent count and reasoning effort to fit the task and budget. Decide implementation delegation and independent review separately. If a preferred model is unavailable, choose another suitable authorized model or work locally.
- Subagents must not recursively delegate unless explicitly authorized.
