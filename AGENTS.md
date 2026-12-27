# AGENTS

## Core Rules

- If `PROJECT_AGENTS.md` exists in the repository root, read it immediately and treat it as additional mandatory project instructions.
- Before working on frontend code, read [AGENTS.react.md](AGENTS.react.md) for React or [AGENTS.effect-ui.md](AGENTS.effect-ui.md) for Effect UI HTML. Read both when changing both renderers. These files supplement the shared rules below.
- Prefer the smallest correct change that fits the existing architecture.
- Keep frontend and backend concerns separated unless a feature explicitly spans both.
- Use project conventions already present in nearby files before introducing new patterns.
- Do not edit generated or registry-managed files unless explicitly requested.

## i18n

- English and French are required for all public-facing strings.
- Translate public-facing strings with paraglide.js and the Vite plugin.
- Let the Paraglide Vite plugin compile translations automatically during development and builds. Do not run manual Paraglide compilation commands (such as `paraglide-js compile`) or rewrite `src/paraglide/`; doing so can conflict with the running Vite server and trigger reload loops.
- Store translations in `src/messages/en.json` and `src/messages/fr.json`.
- Import generated messages from `src/paraglide/messages` instead of hardcoding UI copy.

## Architecture

The application is divided into two areas: frontend and backend.

### Frontend

- Use the host application's frontend stack and the matching KrakStack registry components. Share schemas and behavior across renderers rather than coupling them to either router.
- Before building an interactive control from lower-level primitives, check **shadcn/ui for React** or **EffectCN for Effect UI HTML**. Use plain semantic markup for ordinary content and layout.
- Load and mutate server data through Effect services using the renderer-specific client patterns linked above.
- Prefer existing app form, table, dialog, and data-fetching patterns before adding new abstractions.
- Keep failures in optional widgets local so the surrounding page remains usable. Show an explicit error and retry when the page requires the failing dependency.

### Backend

- Effect application services.
- Effect Postgres with `SqlClient` and `SqlSchema` for database access.
- Effect HttpApi, HttpServer, OpenAPI, and OpenTelemetry for API and runtime concerns.
- Effect durable workflows for long-running, retryable, or resumable orchestration.

## Folder Structure

- `public/` contains static assets.
- `scripts/` contains build and utility scripts.
- `tmp/` contains local temporary files that should not be committed.
- `src/components/` contains UI components.
- `src/db/` contains the Effect SQL migration runner.
- `src/db/migrations/` contains versioned SQL migrations.
- `src/lib/` contains shared utilities.
- `src/messages/` contains i18n source files.
- `src/paraglide/` contains generated i18n runtime. Do not edit directly.
- `src/routes/` contains route-level page components
- `src/router.ts` contains route specification based on routes in `src/routes`
- `src/services/` contains Effect service definitions, API handlers, schemas, and client integrations.
- `src/api.ts` defines the root Effect API.

### Multi-platform Components

Keep shared code and platform views in one component directory. Add only the files the component needs.

```text
src/components/<name>/
├── index.ts    # Shared model, behavior, and localized defaults
├── schema.ts  # Shared Effect prop schemas and inferred types
├── react/index.tsx # React view
├── html/index.ts   # Effect UI HTML view
└── classes.ts # Shared Tailwind classes, when needed
```

Keep renderer-specific rendering and event wiring in the platform files. Export the same component name from each platform module and let the import path select the renderer. If a caller needs both, alias them at the import site.

Define common props for multi-platform components once in `schema.ts`. Effect UI HTML uses the schema directly, and React imports its inferred type. Add renderer-specific props at the platform boundary.

For every new or ported multi-platform component with local state, start from the [shared model pattern](docs/multi-platform-component-style.md#shared-models): export `<component>Options` and `<component>Behaviours` from `index.ts`. Renderer files wire those exports to the view; don't define a separate model for each renderer. Keep controlled values host-owned, and import upstream primitives instead of rebuilding them.

Follow the [multi-platform component style guide](docs/multi-platform-component-style.md) for web style overrides, shared form validation, package exports, and registry previews.

## Code Practices

- Prefer arrow functions `() => void` over function expressions `function () {}` except where Effect generator APIs require `function*`.
- Avoid `as any`, `as Type`, and `as unknown` unless absolutely necessary.
- Use Effect `Schema` for validation. Do not use Zod or other validation libraries.
- Prefer Effect-native integrations over ad hoc boundaries: use `FetchHttpClient`/`HttpClient` instead of raw `fetch`, Effect `Schema` codecs such as `Schema.fromJsonString(...)` and `HttpClientResponse.schemaBodyJson(...)` instead of manual `JSON.parse` or custom validation, and typed Effect errors instead of broad `try`/`tryPromise` wrappers.
- Use `Effect.try` or `Effect.tryPromise` only when wrapping a non-Effect API that has no suitable Effect adapter; keep the boundary as small as possible and map failures into domain-specific errors.
- Annotate schemas with `.annotate({ identifier: "Name" })`.
- Use `Schema.toStandardSchemaV1(...)` when integrating Effect schemas with form validators.
- Use `Effect.fn` for service methods when practical.
- Expose `SqlSchema` operations directly when they already provide the complete service method; do not add pass-through `Effect.fn` wrappers.
- Add OpenTelemetry through Effect runtime patterns where relevant.

### Runtime Portability

- Use `FileStorage` from `@krak-stack/registry/file-storage` for private files. Supply `FileStorage.layerFileSystem({ directory })` with Effect `FileSystem` and `Path` for a private persistent directory, `FileStorage.layerBucket` for bound Effect clients, `layerS3` from `/file-storage/s3`, `layerR2` from `/file-storage/r2`, or `FileStorage.layerMemory` in tests. Keep credentials, runtime bindings and optional provider dependencies in the host.
- Use `FileStorage.layerBinding` for an Effect that acquires a bucket, including Alchemy. Use `@krak-stack/registry/assets/bound` for Assets without the S3 peer.
- Use `FileTransfers` from `@krak-stack/registry/file-transfers` when a private store needs expiring HTTP URLs. Give each directory or bucket a stable unique `bucketId`, transfer table and route. Run PUT handlers outside SQL transactions. Authorize access and choose file keys in the owning service before issuing URLs. Preserve provider-native streaming when supported.
- Every service must run on Bun, Node.js, and workerd. Select runtime adapters at the composition root using Effect layers. Prefer capabilities (for example, atomic SQL batches) over checks for a vendor, driver name, or global. Keep runtime-specific imports out of shared entry points.
- When a runtime choice is necessary, define the supported runtimes as a closed union and use `Match.exhaustive` or `satisfies Record<Runtime, ...>` for adapter and test selection. Reject unknown runtimes explicitly. Do not assume a non-Bun process is Node.js.

- Keep application code, shared packages, and script logic runtime-agnostic. Before reaching for a `node:*` import or a `Bun.*` API, check the project's installed Effect version for an existing module or service that meets the need. If one exists, use it instead (for example, `FileSystem` for file I/O and `Path` for path manipulation).
- Depend on Effect's runtime-neutral interfaces and provide runtime-specific layers at the entry point. If no suitable Effect API exists and runtime-specific code is unavoidable, isolate it in a small adapter and document why it is needed.
- Before finishing a change, review added or modified code for ad hoc runtime calls and replace them wherever Effect already provides an equivalent. Using Bun to launch a script does not require the script logic to use Bun APIs.

## Schema

- Use Effect `Schema` for all parsing, decoding, validation, and type-safe boundary checks.
- Define reusable schemas in the nearest `schema.ts` file and annotate them with `.annotate({ identifier: "Name" })`.
- Validate untrusted inputs at boundaries using Effect schema decoders, including API payloads, query params, route params, form inputs, external API responses, environment variables, JSON blobs, and persisted data.
- Do not write custom runtime validation such as `typeof value === "object"`, `Array.isArray(value)`, manual property checks, custom type guards, or ad hoc `JSON.parse` validation when an Effect `Schema` can express the shape.
- Prefer Effect codecs and helpers such as `Schema.decodeUnknown`, `Schema.decodeUnknownSync`, `Schema.fromJsonString(...)`, and `HttpClientResponse.schemaBodyJson(...)` over manual parsing.
- Keep validation failures typed and explicit. Map schema parse errors into domain-specific errors where needed instead of throwing broad errors.
- Use custom predicates only inside Effect schema refinements or filters, and only when the rule cannot be represented with built-in schema combinators.

## Services

Use service-based design for CRUD, features, integrations, and related domain concerns.

A typical service should use this structure:

- `src/services/<name>/schema.ts` defines Effect schemas, payload schemas, route params, and standard schema exports.
- `src/services/<name>/index.ts` implements the Effect `Context.Service` and exposes production and test layers where needed.
- `src/services/<name>/workflows.ts` defines versioned durable workflows and their activity orchestration.
- `src/services/<name>/api.group.ts` defines the HttpApiGroup contract.
- `src/services/<name>/api.builder.ts` wires the service into the root API with auth and error mapping.
- `src/services/<name>/client/` holds the typed API client and client-side data integration. Follow the renderer-specific guide for state bindings.
- `src/services/<name>/client/components/` holds reusable service UI, such as forms and tables.
- When an app keeps separate renderer integrations for a service, scope the bindings and views under `client/react/` and `client/effect-ui/`, with forms and tables in each renderer’s `components/` directory. These consumer-owned views do not need the shared registry component layout.
- Scope authenticated client caches to a host-provided, non-secret key that changes when the authenticated session or tenant changes. Remount session-owned views on that change to discard drafts and pending UI state. The key is for caching only, never authorization.

Keep route-level page components in `src/routes/` and compose reusable service UI there.

Service methods should accept object inputs, scope by the current user or tenant where applicable, and avoid exposing cross-tenant data.

## Database

- Start with `SqlCapabilities.make(sql)` from `@krak-stack/registry/sql` for dialect validation, codecs, timestamps, insert-once semantics and atomic writes. Pass the same client used for the statements. Keep domain queries and tenant predicates in the service. Extend shared helpers when the same dialect behavior applies across services.
- Use `runSqlMigrations` from `@krak-stack/registry/sql-migrations` for ordered replayable DDL on MySQL or batch-only SQLite. Keep migration statements and ledger names service-owned. Retain existing Effect Migrator histories and use a new migration ID for changes.
- Every SQL-backed service must support PostgreSQL, MySQL, and SQLite on each runtime. Services without persistence need no SQL dependency. Prefer portable SQL and one ordered migration history. Keep published migrations intact. Isolate dialect-specific fragments, result codecs, locking, and transaction requirements.
- Preserve tenant isolation, uniqueness, atomicity, and replay guarantees on every backend. A typed rejection is a compatibility gap and does not count as support. Document any additional infrastructure required to satisfy the service contract.
- Use `sql.onDialect(...)` for exhaustive dispatch across Effect's `pg`, `mysql`, `sqlite`, `mssql`, and `clickhouse` dialects. `onDialectOrElse` is lint-blocked except in the frozen Events migration module. Keep new migrations outside that module. Reject unsupported dialects with a typed error before running SQL, including when automatic migrations are disabled.
- Only use `sql.batch` without `withTransaction` for atomic writes when the supplied driver guarantees an atomic batch. Account for implicit DDL commits on MySQL.

- Depend directly on `SqlClient.SqlClient` in persistence services instead of wrapping it in an application database service.
- Define reusable SQL request and result schemas in the service's `schema.ts`, then use `SqlSchema.findAll`, `findOne`, or `findOneOption` for request encoding, result decoding, and row cardinality.
- Prefer explicit Effect schemas for straightforward select, create, and update representations. Introduce `Model.Class` only when database, insert, update, and JSON variants differ enough to justify it.
- Write parameterized SQL explicitly and include the current user or tenant in every applicable read, update, and delete predicate.
- Do not use an ID-only generated repository for tenant-owned records when it cannot enforce the tenant predicate.
- Define database-agnostic migration loaders with `Migrator.fromRecord(...)` and write their effects against `SqlClient.SqlClient`.
- Prefer the generic `Migrator` and `SqlClient` APIs when no PostgreSQL-specific capability is needed. Use `PgMigrator`, `PgClient`, or another dialect module only for its runner, layer, or dialect-specific behavior.
- Run PostgreSQL migration loaders through `PgMigrator.run(...)` during application layer acquisition before dependent services are exposed.
- Treat migration names and completed migrations as compatibility boundaries. Add a new migration instead of editing one that may have run in another environment.

## Workflows

Use Effect durable workflows for operations that must survive interruption, retry individual steps, resume later, or coordinate multiple services over time.

- Define the shared `ClusterWorkflowEngine` layer in `src/services/workflow.ts` and provide its database and runner dependencies at the application composition root.
- Define service-owned workflows in `src/services/<name>/workflows.ts` with `Workflow.make(...)` and export their `toLayer(...)` implementation.
- Version workflow and activity names, such as `CreateExampleV1` and `PersistExampleV1`. Treat persisted workflow names and payload schemas as compatibility boundaries.
- Give every workflow a stable idempotency key derived from a caller-provided request or domain identifier.
- Wrap side effects in `Activity.make(...)` and define serializable Effect schemas for workflow payloads, successes, and typed errors.
- Keep HTTP, authentication, and request-specific concerns at the API boundary. Pass validated actor or tenant identifiers into the workflow payload.
- Keep durable orchestration in `workflows.ts`; keep reusable domain and persistence operations in the service.
- Compose each workflow layer with its service dependencies, then provide the shared workflow engine layer at the application root.

## API

- Define the root API in `src/api.ts` as `{Project}Api`. Put its application-wide client beside it in `src/api-client.ts` and name it `{Project}ApiClient`, using the same PascalCase project name.
- Merge service API groups into the root API with `.add(...)`.
- Keep API-wide OpenAPI annotations on the root API. Add OpenAPI annotations to every `HttpApiGroup` and every `HttpApiEndpoint` at its definition.
- OpenAPI documentation is served at `/api/docs`.
- MCP server support is served at `/api/mcp`. Register Effect toolkits with `McpServer.registerToolkit` and compose the transport with `McpServer.layerHttp`; use `@krak-stack/httpapi-toolkit` to generate tools from an HttpApi. Select exposed operations explicitly and keep authentication and authorization application-owned.
- CLI support should use `@krak-stack/httpapi-cli`.

## Tooling

- Use KrakStack Components where possible and keep installed registry components current.
- The shadcn CLI installs registry source files for both renderers. The CLI does not determine the renderer; the registry item does.
- For KrakStack items, use the consuming app's `@krak-stack` alias in `components.json`. Select the registry item for the correct renderer. Do not copy registry item files manually unless explicitly requested.
- Before creating a custom component, check the shadcn MCP server for an item compatible with the host renderer.
- Use shadcn through the registry workflow. If needed, initialize MCP with `bunx --bun shadcn@latest mcp init --client opencode`.

## Testing

- Registry service tests share `src/services/test-databases.ts` (`databases` or `transformedDatabases`) and the packaged contract in `src/services/persistence-contract.ts`. Reuse these fixtures when adding services. Run `bun run services:test:matrix` with both test URLs for the required runtime/database matrix.
- Test meaningful behavior and regression risks: business rules, authorization, tenant isolation, persistence, state transitions, validation, and error handling. Include focused regression tests for bug fixes when practical.
- Do not add or run tests solely for copy, translations, documentation, styling, layout, or static markup unless explicitly requested. Test UI changes only when meaningful behavior changes.
- Reuse existing coverage and prefer the smallest test at the lowest effective layer; do not duplicate cases across unit, integration, and end-to-end tests.
- For frontend tests, follow the testing guidance in [AGENTS.react.md](AGENTS.react.md#testing) or [AGENTS.effect-ui.md](AGENTS.effect-ui.md#testing).
- Use Vitest with `@effect/vitest`, importing `describe`, `expect`, and `it` from it. Keep `*.test.ts` / `*.test.tsx` beside code; use `it.effect` and `Effect.provide(...)` for Effect programs.
- Isolate mutable state with fresh test layers or explicit resets.
- Run a shared persistence contract with real PostgreSQL (`TEST_DATABASE_URL`), MySQL (`TEST_MYSQL_URL`), and isolated SQLite. Never use `DATABASE_URL`. Run migrations first and use `SqlClient` with parameterized SQL for setup and cleanup. Pure logic needs no database.
- Exercise every service on Bun and Node.js with their actual adapters and run the bundled package in workerd (for example, via Miniflare) with native bindings. SQL-backed services require all nine runtime/database combinations. Cover tenant isolation, rollback or atomic batch failure, and replay where applicable. Report missing and skipped combinations explicitly; a full matrix check must fail if any required combination or fixture is missing.
- Assert observable outcomes with accessible locators. Avoid incidental prose, CSS classes, DOM structure, and presentation snapshots unless they are explicit requirements.
- In integration and end-to-end tests, use unique, deterministic data, isolate sessions, and clean up persistent state.

## Checks

- Match checks to risk; do not run everything by default. Run focused tests for behavior changes and broader suites only when needed.
- Documentation-only changes need no application tests or type checks. For copy or presentation changes, use formatting, compilation checks, or visual review only when useful.
- Use Bun 1.4.3's `bun check` command for TypeScript changes when practical; scope `bun lint` and `bun fmt` to changed files when supported and avoid unrelated churn.
- Report checks run and blockers; never imply unrun checks passed.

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

For the shared workflow engine layer, read `src/services/workflow.ts` in this repository.
