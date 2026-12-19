## Overview

`lint-format` installs root-level Bun formatter and Oxlint configuration for KrakStack projects.

## Included Files

- `bunfig.toml` — Bun formatter config with 80-column formatting, package key sorting, and Tailwind CSS class sorting
- `.oxlintrc.json` — Oxlint config for React, TypeScript, browsers, and Node.js

## Choices

- Ignores installed agent tooling
- Uses Bun's built-in formatter with settings in the `[fmt]` section of `bunfig.toml`; no formatter dependency or package script is needed
- Enables `sortTailwindcss` for shadcn/Tailwind projects
- Disables `eslint/require-yield` because Effect uses generator functions as a DSL
- Enables Vitest globals only in test files

## Usage

Use Bun 1.4.4 or later. Install the registry item:

```bash
bunx shadcn@latest add @krak-stack/lint-format
```

If you already have a `bunfig.toml`, merge its existing sections with the supplied `[fmt]` section rather than replacing unrelated settings.

Format directly with Bun:

```bash
bun fmt
```

Run checks locally or in CI:

```bash
bun fmt --check
bunx oxlint
```
