# AGENTS

## Core Rules

- If `PROJECT_AGENTS.md` exists in the repository root, read it immediately and treat it as additional mandatory project instructions.
- Keep shared conventions here, renderer-specific guidance in the corresponding frontend guide, and repository-only instructions in `PROJECT_AGENTS.md`. Link to an existing rule instead of copying it.
- Before working on frontend code, read [AGENTS.react.md](AGENTS.react.md) for React or [AGENTS.effect-ui.md](AGENTS.effect-ui.md) for Effect UI HTML. Read both when changing both renderers. These files supplement the shared rules below.
- Prefer the smallest correct change that fits the existing architecture.
- Keep frontend and backend concerns separated unless a feature explicitly spans both.
- Search nearby code and shared components, services, schemas, and helpers before adding a new implementation. Extend an existing one when it already owns the behavior.
- Do not edit generated or registry-managed files unless explicitly requested.

## i18n

- Translate public-facing strings in all supported locales. Follow the project's message file locations and use generated message functions for UI copy.
- When using Paraglide with Vite, let the plugin compile translations. Manual compilation or edits to generated messages can trigger reload loops.

## Architecture

- Use the host application’s frontend stack and existing controls. Use semantic markup for ordinary content and layout.
- Load and mutate server data through Effect services using the renderer-specific client patterns linked above.
- Prefer existing app form, table, dialog, and data-fetching patterns before adding new abstractions.
- Keep failures in optional widgets local so the surrounding page remains usable. Show an explicit error and retry when the page requires the failing dependency.
- Build backend features as [Effect services](#services). Follow the [database](#database), [workflow](#workflows), and [API](#api) rules where applicable. Use Effect HttpServer and OpenTelemetry at runtime boundaries.

## Folder Structure

Follow the host project's directory structure. Use this layout for new projects:

- `public/` contains static assets.
- `scripts/` contains build and utility scripts.
- `tmp/` contains local temporary files that should not be committed.
- `src/components/` contains UI components.
- `src/db/` contains the Effect SQL migration runner.
- `src/db/migrations/` contains versioned SQL migrations.
- `src/lib/` contains shared utilities.
- `src/messages/` contains i18n source files.
- `src/paraglide/` contains the generated i18n runtime. Do not edit it directly.
- `src/routes/` contains route-level page components, such as `tasks/index.ts` and `tasks/$taskId.ts` (use `.tsx` for React).
- `src/router.ts` defines routes for pages in `src/routes/`.
- `src/services/` contains [Effect services](#services), API handlers, schemas, and client integrations.
- `src/api.ts` defines the [root Effect API](#api).
- `src/api-client.ts` defines the application-wide API client.

### Multi-platform Components

Keep shared code and platform views in one component directory. Add only the files the component needs.

```text
src/components/<name>/
├── index.ts        # Shared model, behavior, and localized defaults
├── schema.ts       # Shared Effect prop schemas and inferred types
├── react/index.tsx # React view
├── html/index.ts   # Effect UI HTML view
└── classes.ts      # Shared Tailwind classes, when needed
```

Keep renderer-specific rendering and event wiring in the platform files. Export the same component name from each platform module and let the import path select the renderer. If a caller needs both, alias them at the import site.

Define common props for multi-platform components once in `schema.ts`. Effect UI HTML uses the schema directly, and React imports its inferred type. Add renderer-specific props at the platform boundary.

For stateful components, export `<component>Options` and `<component>Behaviours` from `index.ts`. Both renderers use the same model. Keep controlled values host-owned.

## Code Practices

- Prefer arrow functions `() => void` over function expressions `function () {}` except where Effect generator APIs require `function*`.
- Avoid `as any`, `as Type`, and `as unknown` unless absolutely necessary.
- Use `HttpClient` with `FetchHttpClient` for HTTP requests. Decode responses as described in [Schema](#schema).
- Use `Effect.try` or `Effect.tryPromise` only when wrapping a non-Effect API that has no suitable Effect adapter; keep the boundary as small as possible and map failures into domain-specific errors.

### Runtime Portability

- Use runtime-neutral Effect interfaces in services, packages, and scripts. Select adapters by capability where possible and support the project's declared runtimes.
- Check the installed Effect version for services such as `Config`, `FileSystem`, and `Path` before using `process`, `Bun`, or Node built-ins. Isolate unavoidable host APIs in documented adapters and provide their layers at the composition root.
- When a runtime choice is necessary, define the supported runtimes as a closed union and use `Match.exhaustive` or `satisfies Record<Runtime, ...>` for adapter and test selection. Reject unknown runtimes explicitly. Do not assume a non-Bun process is Node.js.

## Schema

- Use Effect `Schema` for parsing and validation. Do not use Zod or other validation libraries. For form validators use `Schema.toStandardSchemaV1(...)`.
- Define reusable schemas in the nearest `schema.ts` file and annotate them with `.annotate({ identifier: "Name" })`.
- Validate untrusted inputs at boundaries using Effect schema decoders, including API payloads, query params, route params, form inputs, external API responses, environment variables, JSON blobs, and persisted data.
- Do not write custom runtime validation such as `typeof value === "object"`, `Array.isArray(value)`, manual property checks, custom type guards, or ad hoc `JSON.parse` validation when an Effect `Schema` can express the shape.
- In Effect programs, yield `Schema.decodeUnknownEffect` for untrusted inputs or `Schema.decodeEffect` for inputs already typed as the encoded value. Use `Schema.fromJsonString(...)` for JSON text and `HttpClientResponse.schemaBodyJson(...)` for HTTP responses.
- Keep validation failures typed and explicit. Map schema parse errors into domain-specific errors where needed instead of throwing broad errors.
- Use custom predicates only inside Effect schema refinements or filters, and only when the rule cannot be represented with built-in schema combinators.

## Services

Follow the existing service layout. In a new project, use `src/services/<name>/` with the following files as needed:

- `schema.ts` defines Effect schemas, payload schemas, route params, and standard schema exports.
- `index.ts` implements the Effect `Context.Service` and exposes production and test layers where needed.
- `workflows.ts` defines versioned durable workflows and their activity orchestration.
- `api.group.ts` defines the HttpApiGroup contract.
- `api.builder.ts` wires the service into the root API with auth and error mapping.
- `client/` holds the typed API client and client-side data integration. Follow the renderer-specific guide for state bindings.
- `client/components/` holds reusable service UI, such as forms and tables.
- When an app keeps separate renderer integrations for a service, scope the bindings and views under `client/react/` and `client/effect-ui/`, with forms and tables in each renderer’s `components/` directory.
- Scope authenticated client caches to a host-provided, non-secret key that changes when the authenticated session or tenant changes. Remount session-owned views on that change to discard drafts and pending UI state. The key is for caching only, never authorization.

Service methods should accept object inputs and scope access to the current user or tenant. Expose complete `SqlSchema` operations directly without pass-through wrappers.

### Tracing and logging

- Use `Effect.fn("Service.operation")` for reusable service operations. Keep `Effect.gen` for inline programs and service construction. Use `Effect.fnUntraced` for hot paths or work covered by an existing span, and explain why at the definition.
- Use stable literal span names. Put request-specific values in safe span attributes. Keep secrets and personal data out of telemetry.
- Use Effect logging instead of global `console` calls.

## Database

- Support the project's configured databases. Preserve tenant isolation, uniqueness, atomicity, and replay guarantees on each. Isolate dialect-specific SQL, codecs, locking, and transaction requirements.
- When dispatching by dialect, use `sql.onDialect(...)` and reject unsupported dialects explicitly before executing SQL.
- Keep migration statements and ledger names service-owned. Preserve published migration names and histories; add a new migration ID for changes.
- Only use `sql.batch` without `withTransaction` for atomic writes when the supplied driver guarantees an atomic batch. Account for implicit DDL commits on MySQL.
- Depend directly on `SqlClient.SqlClient` in persistence services instead of wrapping it in an application database service.
- Define reusable SQL request and result schemas in the service's `schema.ts`, then use `SqlSchema.findAll`, `findOne`, or `findOneOption` for request encoding, result decoding, and row cardinality.
- Prefer explicit Effect schemas for straightforward select, create, and update representations. Introduce `Model.Class` only when database, insert, update, and JSON variants differ enough to justify it.
- Write parameterized SQL explicitly and include the current user or tenant in every applicable read, update, and delete predicate.
- Do not use an ID-only generated repository for tenant-owned records when it cannot enforce the tenant predicate.
- Define database-agnostic migration loaders with `Migrator.fromRecord(...)` and write their effects against `SqlClient.SqlClient`.
- Prefer the generic `Migrator` and `SqlClient` APIs when no PostgreSQL-specific capability is needed. Use `PgMigrator`, `PgClient`, or another dialect module only for its runner, layer, or dialect-specific behavior.
- Run PostgreSQL migration loaders through `PgMigrator.run(...)` during application layer acquisition before dependent services are exposed.

## Workflows

Use Effect durable workflows for operations that must survive interruption, retry individual steps, resume later, or coordinate multiple services over time.

- Define service workflows with `Workflow.make(...)` and export their `toLayer(...)` implementations. Provide the workflow engine, database, and runner dependencies at the application composition root.
- Version workflow and activity names, such as `CreateExampleV1` and `PersistExampleV1`. Treat persisted workflow names and payload schemas as compatibility boundaries.
- Give every workflow a stable idempotency key derived from a caller-provided request or domain identifier.
- Wrap side effects in `Activity.make(...)` and define serializable Effect schemas for workflow payloads, successes, and typed errors.
- Keep HTTP, authentication, and request-specific concerns at the API boundary. Pass validated actor or tenant identifiers into the workflow payload.
- Keep durable orchestration in `workflows.ts`; keep reusable domain and persistence operations in the service.

## API

- Define the root API in `src/api.ts` as `{Project}Api`. Put its application-wide client beside it in `src/api-client.ts` and name it `{Project}ApiClient`, using the same PascalCase project name.
- Merge service API groups into the root API with `.add(...)`.
- At each definition, add OpenAPI `title` and `description` to `HttpApi` and `HttpApiGroup`, and `summary` and `description` to `HttpApiEndpoint`. Groups and endpoints explicitly excluded from OpenAPI are exempt.
- When exposing MCP tools, register them with `McpServer.registerToolkit` and compose HTTP transport with `McpServer.layerHttp`. Select operations explicitly and keep authentication and authorization application-owned.

## Tooling

- Check installed components before creating a control. In projects using shadcn, search the configured registries via MCP and install the renderer-specific item through the CLI using the aliases in `components.json`. Do not copy managed files manually unless explicitly requested.
- Explain necessary lint suppressions with `-- reason` or a preceding comment. Scope exceptions to the files that require them.

## Testing

- Test meaningful behavior and regression risks: business rules, authorization, tenant isolation, persistence, state transitions, validation, and error handling. Include focused regression tests for bug fixes when practical.
- Do not add or run tests solely for copy, translations, documentation, styling, layout, or static markup unless explicitly requested. Test UI changes only when meaningful behavior changes.
- Reuse existing coverage and prefer the smallest test at the lowest effective layer; do not duplicate cases across unit, integration, and end-to-end tests.
- For frontend tests, follow the testing guidance in [AGENTS.react.md](AGENTS.react.md#testing) or [AGENTS.effect-ui.md](AGENTS.effect-ui.md#testing).
- Import `describe`, `expect`, and `it` from `@effect/vitest`. Keep `*.test.ts` / `*.test.tsx` beside code. Use `it.effect` and `Effect.provide(...)` for Effect programs, or `it.live` when real timers are required.
- Isolate mutable state with fresh test layers or explicit resets.
- Use dedicated test databases, never `DATABASE_URL`. Run migrations first and use parameterized SQL for setup and cleanup. Pure logic needs no database.
- Exercise supported runtime and database combinations with their actual adapters. Cover tenant isolation, rollback or atomic batch failure, and replay where applicable. Report missing or skipped combinations.
- Assert observable outcomes with accessible locators. Avoid incidental prose, CSS classes, DOM structure, and presentation snapshots unless they are explicit requirements.
- In integration and end-to-end tests, use unique, deterministic data, isolate sessions, and clean up persistent state.

## Checks

Choose checks based on what changed. Run these commands from the project root. Follow `PROJECT_AGENTS.md` and use `bun run lint` or `bun run test` when `package.json` defines project-specific scripts.

| Command           | When to use it                                                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `bun fmt <file>`  | Format changed files in place. Use `bun fmt --check <file>` to verify formatting without writing.                                    |
| `bun check`       | Type-check the TypeScript project. Use `bun check <file>` to check one file and its imports.                                         |
| `bun lint <file>` | Check changed code for lint violations. Review fixes before applying them with `--fix`.                                              |
| `bun test <file>` | Run a focused test with Bun’s built-in runner. For Vitest projects, use `bun run test <file>` when the script accepts a file filter. |

Start with focused [tests](#testing) for behavior changes. Broaden coverage when shared code or public types change. Documentation alone needs no type checks or application tests. For copy or presentation changes, use formatting, compilation, or visual review as needed.

Report which checks ran, their results, and any blockers.
