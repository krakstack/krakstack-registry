# Project-Specific Agent Instructions

## Releases

- Prefer patch releases by default, including component additions and API changes. Use a minor or major bump only when explicitly requested by the user.
- Use Changesets to record release notes and apply version bumps; do not manually edit package versions.

## Language Lists

- In the UI language switcher, always display language names in their own language (autonyms), regardless of the active UI locale: use `English` and `Français`, never `Anglais` or `French`. This includes message overrides and helps users find a familiar language. Surrounding labels should still follow the UI locale. Editing-locale selectors may display language names translated into the user's UI language.

## Registry Metadata

- Edit each item's shadcn `registry-item.json` beside its feature. Use `react/registry-item.json` or `html/registry-item.json` for renderer-specific items. `registry.catalog.json` lists the manifest paths in display order; the root `registry.json` is generated.
- Keep feature `description.en.md` and `description.fr.md` as plain Markdown. Put their bilingual `title` and `description`, shared `section` and `order`, and optional `install` metadata under `meta` in the item manifest. Do not list package-only items in `registry.catalog.json`.
- When changing a registry item, set its source `meta.updatedAt` value to the current date in `YYYY-MM-DD` format.
- When adding a registry item, set both `meta.createdAt` and `meta.updatedAt` to the current date in `YYYY-MM-DD` format.
- Run `bun run registry:build` after changing registry source or metadata so generated registry artifacts stay current.

## End-to-End Services

- Follow the [end-to-end service guide](docs/end-to-end-services.md) for service boundaries, root API registration, and client integration. Use Docs as the read-only example and Assets as the authenticated workflow example.

## Shared guides and components

- The `agents` item distributes `AGENTS.md`, `AGENTS.react.md`, and `AGENTS.effect-ui.md` to other projects. Keep this file local and out of the item. Put site-specific paths, scripts, infrastructure, and exceptions here.
- This site uses Effect UI routing and supports both renderers in the registry. Follow the [multi-platform component style guide](docs/multi-platform-component-style.md) for shared models, form validation, styles, package exports, and previews.
- Use the `@krak-stack` alias in `components.json`. Select `/react` exports or `-react` source items for React and `/html` exports or `-html` items for Effect UI. For example, install `@krak-stack/data-table-html` for HTML.
- Provide the browser layer at the app root as in `examplesBrowserLayer()`. Reuse the shared Effect UI DevTools server at `http://127.0.0.1:4774` and point the OpenCode `effect-ui` MCP entry at `http://127.0.0.1:4774/mcp`.

## Site conventions

- English and French are required for public copy. Store translations in `src/messages/en.json` and `src/messages/fr.json`; import from `src/paraglide/messages`.
- Use `public/` for static assets, `scripts/` for utilities, and `tmp/` for uncommitted temporary files. Shared utilities live in `src/lib/`. `src/router.ts` defines routes for pages in `src/routes/`.
- Serve OpenAPI at `/api/docs` and the application MCP server at `/api/mcp`. Use `@krak-stack/httpapi-adapters` for `Cli.fromHttpApi()`, `Toolkit.fromHttpApi()` and `Mcp.fromHttpApi()`.

## Registry services

- Support Bun, Node.js, and workerd. SQL-backed services must support PostgreSQL, MySQL, and SQLite on every runtime. A typed rejection of a required combination is a compatibility gap.
- Provide `SqlClient` and `FileStorage` to `Assets.layer(options)`. Use `R2FileStorage.layer(env.FILES)` from `@krak-stack/registry/file-storage/r2` for a native Worker binding. It always transfers files through the authenticated Assets API. For S3-compatible storage, import `S3FileStorage` from `@krak-stack/registry/file-storage/s3`. Use `.layer(config)` for static credentials or `.layerWithCredentials({ bucket })` with a host-provided Distilled credential provider and Effect HTTP client for rotating keys. S3 defaults to presigned URLs; set `mode: "direct"` on `Assets.layer` to route transfers through the API. Keep credentials server-side and buckets private.
- Start with `SqlCapabilities.make(sql)` from `@krak-stack/registry/sql` for dialect validation, codecs, timestamps, insert-once semantics and atomic writes. Pass the same client used for the statements. Keep domain queries and tenant predicates in the service. Extend shared helpers when the same dialect behavior applies across services.
- Use `runSqlMigrations` from `@krak-stack/registry/sql-migrations` for ordered replayable DDL on MySQL or batch-only SQLite. `src/db/` holds the migration runner and `src/db/migrations/` the versioned migrations.
- Only `src/services/events/migrations.ts` may use `onDialectOrElse`. Keep that module frozen and put new migrations elsewhere.
- Read `src/services/workflow.ts` before changing the shared `ClusterWorkflowEngine` layer.

## Checks

- Use Bun 1.5.0. For TypeScript changes use `bun check` when practical. Use `bun run lint` for the resource-limited Oxlint command and `bun fmt` for formatting. See the [lint rules](https://krakstack.net/en/docs/lint-format). Run `bun run test:lint` for plugin changes.
- Run focused Playwright specs with `bun run test:e2e -- e2e/<name>.spec.ts` or `bun run test:e2e -- --grep "<test name>"`.
- Reuse `databases` or `transformedDatabases` from `src/services/test-databases.ts` and the contract in `src/services/persistence-contract.ts`. Run `bun run services:test:matrix` with `TEST_DATABASE_URL`, `TEST_MYSQL_URL`, and isolated SQLite. Exercise the actual Bun and Node.js adapters and the bundled package in workerd with native bindings. The full matrix must fail if any required combination or fixture is missing.

## Examples

KrakStack examples are the canonical architecture reference for this project. Prefer the configured `krakstack` project reference. If it is unavailable, use `https://github.com/krakcons/krakstack/tree/main/src/agent-examples`.

Before implementing or substantially refactoring one of the areas below, read the corresponding KrakStack example and the nearest equivalent implementation in this repository.

| Task                  | Required KrakStack reference                         |
| --------------------- | ---------------------------------------------------- |
| Effect service        | `src/agent-examples/services/example/index.ts`       |
| Effect schemas        | `src/agent-examples/services/example/schema.ts`      |
| SQL migration runner  | `src/agent-examples/db/migrate.ts`                   |
| Versioned migration   | `src/agent-examples/db/migrations/0001_initial.ts`    |
| Durable workflows     | `src/agent-examples/services/example/workflows.ts`   |
| HttpApi contract      | `src/agent-examples/services/example/api.group.ts`   |
| HttpApi handlers      | `src/agent-examples/services/example/api.builder.ts` |
| Root API registration | `src/agent-examples/api.ts`                          |
| Root API client       | `src/agent-examples/api-client.ts`                   |
| API and Scalar routes | `src/agent-examples/api-handler.ts`                  |
| React bindings and views | `src/agent-examples/services/example/client/react/` (`atom.ts`, `components/form.tsx`, `components/table.tsx`) |
| Effect UI bindings and views | `src/agent-examples/services/example/client/effect-ui/` (`index.ts`, `components/form.ts`, `components/table.ts`) |
