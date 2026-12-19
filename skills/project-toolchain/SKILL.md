---
name: project-toolchain
description: Personal toolchain conventions for setting up new projects, aligning an existing project to the shared baseline, updating that baseline, or diagnosing a mismatch between project declarations and the tools actually running.
---

# Project Toolchain

## Which settings govern a project?

For maintenance, use the repository's runtime declarations, package manager, lockfile, and scripts. Check the versions through the same launcher and environment that will run the project. A different version on PATH is a reason to inspect the environment; it does not authorize rewriting the lockfile or upgrading the project.

For a new project or requested alignment, start at [machine-rebuild's development baseline](E:/Projects/agent-workspace/machine-rebuild/README.md). Its adjacent `tooling-versions.json` records the selected versions, compatibility requirements, and sources. Record the chosen runtime and package manager versions in the project, pin lint and format dependencies exactly as development dependencies, and update the project lockfile.

## Python

Use uv by default (`C:/Users/jnkyl/.local/bin/uv.exe` if absent from PATH). Use the project's `.python-version`, `pyproject.toml`, and `uv.lock` together. For an existing Conda project, use `conda run --no-capture-output -n <env> ...`. Keep package installs inside the project environment. If a dependency or deployment target requires a different Python baseline, identify the constraint and choose a compatible interpreter.

Adapt the shared `ruff.toml` for linting, import ordering, and formatting. The shared `pyright.toml` contains a `[tool.pyright]` table: merge it into the project's `pyproject.toml`, set the Python target and source paths for that project, and run Pyright in its locked environment.

## JavaScript and TypeScript

Prefer TypeScript for new code; keep existing JavaScript unless migration is requested. For new web frontends, the default stack is React, Vite, TypeScript, and pnpm. Adapt `eslint.config.mjs` to the runtime globals, framework plugins, and generated files. For a JavaScript-only project, omit the TypeScript block and its dependencies. Use the shared `prettier.config.json` as `.prettierrc.json`.

On this machine, fnm selects Node. A shell without the interactive profile may run the default Node even inside a project that declares another version. Use `fnm exec --using <project-version> <command>` when needed and verify the package manager in that environment.

## Updating the shared baseline

Check stable releases available through the installation channels documented in machine-rebuild and verify compatibility independently of what is installed. Select npm separately from Node: the bundled npm may differ from the desired version, and switching Node installations can change which npm and pnpm are available. Update the version manifest and affected templates in machine-rebuild. Existing projects retain their own versions until an alignment is requested.
