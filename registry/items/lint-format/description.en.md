## Overview

`lint-format` installs root-level Bun formatter and Oxlint configuration for KrakStack projects.

## Included Files

- `bunfig.toml` — Bun formatter config with 80-column formatting, package key sorting, and Tailwind CSS class sorting
- `.oxlintrc.json` — project-owned config that extends `./oxlint.krakstack.json` and lists ignored paths
- `oxlint.krakstack.json` — shared Effect, TypeScript, and React preset
- `oxlint.plugin.mjs` — local rules for runtime portability, Effect, and Effect UI HTML

## KrakStack lint rules

The package and shadcn presets enable the same custom rules. The levels below are defaults. Use the full `krak-stack/` rule name in project overrides and suppression comments.

### All files, including tests

- **Error — `krak-stack/no-runtime-globals`** flags global `process` and `Bun` access, including `globalThis.Bun`. Read settings with `Config` and inject runtime services. For example, use `Config.String("PORT")` for a string setting instead of reading `process.env.PORT`.
- **Error — `krak-stack/no-runtime-imports`** flags Node built-ins such as `fs` and `node:path`, plus `bun` and `bun:*`. It checks imports, re-exports, dynamic imports, and global `require` calls. Use Effect `FileSystem` and `Path` in shared code. Limit exceptions to runtime adapters.
- **Warning — `krak-stack/require-suppression-reason`** flags unexplained Oxlint, ESLint, and TypeScript suppressions. Add `-- reason` after the lint rule, write the reason after `@ts-expect-error`, or explain it on the preceding line.

```ts
// oxlint-disable-next-line krak-stack/no-runtime-imports -- This Node adapter creates the HTTP server.
import { createServer } from "node:http";
```

### Application code and scripts

These rules cover `.ts` and `.tsx` files in `src/` and `packages/*/src/`, plus `.ts` files in `scripts/`. They skip `components/effectcn/`, `components/ui/`, `paraglide/`, and `*.generated.ts`.

- **Error — `krak-stack/require-openapi-annotations`** requires `title` and `description` on Effect APIs and groups, and `summary` and `description` on endpoints. Chain `.annotate()` or `.annotateMerge(OpenApi.annotations({ ... }))` directly on the definition. Blank strings fail. The preset skips test and spec files. Groups and endpoints marked with `OpenApi.Exclude` set to `true` are exempt.

- **Error — `krak-stack/no-react-primitives-in-html`** flags React UI imports in Effect UI HTML views, including shadcn components and KrakStack `/react` exports. Use EffectCN or the corresponding `/html` export. Type-only imports are allowed.
- **Warning — `krak-stack/prefer-effectcn`** flags kit controls used without their matching EffectCN parts. It also checks inline `Menu` and `Combobox` views for manual lists, items, menu triggers, and combobox inputs and groups. For example, replace `menu.list(h.div)` with `MenuList(h, menu)` from `@/components/effectcn/menu`. Custom combobox triggers, event references, and `VirtualList` are allowed.
- **Warning — `krak-stack/prefer-effect-http`** flags calls to global `fetch()`. Use Effect `HttpClient` and provide `FetchHttpClient.layer` at the entry point so tests can substitute a client.
- **Warning — `krak-stack/prefer-schema-json`** flags `JSON.parse()`. Decode text with `Schema.decodeUnknownEffect(Schema.fromJsonString(MySchema))(text)` or validate an HTTP response with `HttpClientResponse.schemaBodyJson(MySchema)`.
- **Warning — `krak-stack/prefer-redacted-config`** flags `Config.String` and `Config.NonEmptyString` when a literal key looks sensitive, such as `API_KEY` or `DATABASE_PASSWORD`. Use `Config.Redacted("API_KEY")` to avoid logging the value. The rule checks names, so review dynamically named secrets separately.

### Tracing and logging

- **Error — `krak-stack/no-dynamic-span-names`** requires literal names in `Effect.fn`, `withSpan`, `makeSpan`, their scoped variants and `useSpan`. Put request-specific values in safe span attributes. This check covers application code and scripts except tests and specs.
- **Error — `krak-stack/require-named-effect-fn`** rejects anonymous `Effect.fn` calls in services. Use `Effect.fn("Orders.create")(function* (input) { ... })`.
- **Error — `krak-stack/prefer-effect-fn`** flags reusable service functions that directly return `Effect.gen`, including piped generators. Inline callbacks, `make` and `makeX` factories and generators piped through `Effect.withSpan` are exempt. Reserve `Effect.fnUntraced` for documented hot paths or work already covered by a span.

The two service rules cover `.ts` files in `src/services/`, `src/agent-examples/services/` and `packages/*/src/`, excluding clients, components, generated files, tests and specs. The preset also treats `effecttsgo/effect-fn-opportunity`, `effecttsgo/global-console` and `effecttsgo/global-console-in-effect` as errors. Use `Effect.logInfo` or `Effect.logError` for application logs.

### Test files

- **Warning — `krak-stack/no-manual-effect-runtime-in-tests`** flags `Effect.runPromise`, `Effect.runSync`, their `Exit` variants, and `ManagedRuntime.make` in `.test.ts`, `.test.tsx`, `.spec.ts`, and `.spec.tsx` files. Use `it.effect` from `@effect/vitest` and supply test layers with `Effect.provide`.

### Other preset checks

The preset also uses Oxlint’s built-in restrictions to reject Zod imports and `onDialectOrElse`. Use Effect `Schema` and handle each SQL dialect explicitly with `sql.onDialect`. The [recommended Effect rules](https://effect.website/docs/v4/getting-started/devtools#oxlint) provide additional type-aware diagnostics.

## Choices

- Ignores installed agent tooling
- Uses Bun's built-in formatter with settings in the `[fmt]` section of `bunfig.toml`; no formatter dependency or package script is needed
- Enables `sortTailwindcss` for shadcn/Tailwind projects
- Disables `eslint/require-yield` because Effect uses generator functions as a DSL
- Enables Vitest globals only in test files

## Usage

If you use `@krak-stack/registry`, you can load the same Oxlint preset from the package. Install `oxlint@1.90.0`, `oxlint-tsgolint@7.0.2005`, and `@effect/tsgo@0.63.0` as dev dependencies, run `bunx effect-tsgo patch --oxlint`, and use this `oxlint.config.ts`:

```ts
export { default } from "@krak-stack/registry/oxlint";
```

The package also exports the plugin at `@krak-stack/registry/oxlint/plugin`. To install editable files and the Bun formatter settings, use the registry item below.

Use Bun 1.4.4 or later. Install the registry item:

```bash
bunx shadcn@latest add @krak-stack/lint-format
bunx effect-tsgo patch --oxlint
```

Run the patch after dependency installs, for example in `prepare`. If you already have a `bunfig.toml`, merge the supplied `[fmt]` section with your existing settings.

Set `"lint": "oxlint"` in your `package.json` scripts. For existing projects, replace the duplicated rules with `"extends": ["./oxlint.krakstack.json"]`. Keep local overrides and `ignorePatterns` in `.oxlintrc.json`; Oxlint does not inherit ignored paths.

When updating with shadcn, accept replacements for `oxlint.krakstack.json` and `oxlint.plugin.mjs` together. Decline replacement of your local `.oxlintrc.json` and `bunfig.toml`.

Format directly with Bun:

```bash
bun fmt
```

Run checks locally or in CI:

```bash
bun fmt --check
bunx oxlint
```
