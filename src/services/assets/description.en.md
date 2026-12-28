## Description

Store and serve files by organization. Provide `Assets.layer()` with a SQL client for metadata and one [FileStorage](/docs/file-storage) adapter for file contents. The API and workflow workers must use the same bucket and upload limits.

## Choose a storage adapter

| Where files live | Layer to provide | Browser transfers |
| --- | --- | --- |
| Cloudflare R2 via a Worker binding | `R2FileStorage.layer(env.FILES)` | Direct only |
| AWS S3 or an S3-compatible endpoint, including R2 | `S3FileStorage.layer(config)` | Presigned by default, direct optional |
| S3 with rotating credentials | `S3FileStorage.layerWithCredentials({ bucket })` | Presigned by default, direct optional |

Use one of the following examples in place of `Assets.layer()` in the Usage example. Each leaves the SQL client to the host application. Browser clients need neither storage package.

### Native R2 with D1

Bind a private `R2Bucket` as `FILES` and install `@cloudflare/workers-types` as a development dependency. Uploads and previews go through the authenticated API automatically. No S3 keys are required. Omit `sqliteTransactions` for transactional SQL drivers.

```ts
import { Assets } from "@krak-stack/registry/assets";
import { R2FileStorage, type R2Bucket } from "@krak-stack/registry/file-storage/r2";
import { Layer } from "effect";

export const workerAssets = (env: { FILES: R2Bucket }) =>
  Assets.layer({ sqliteTransactions: "atomic-batch" }).pipe(
    Layer.provide(R2FileStorage.layer(env.FILES)),
  );
```

### S3 with static credentials

Install `@distilled.cloud/s3@1.0.0-rc.24` on the server. Load `bucketName`, `region`, `accessKeyId` and `secretAccessKey` from server configuration. `endpoint` and `sessionToken` are optional. The adapter supplies the HTTP client.

```ts
import { Assets } from "@krak-stack/registry/assets";
import { S3FileStorage, type S3Config } from "@krak-stack/registry/file-storage/s3";
import { Layer } from "effect";

export const s3Assets = (config: S3Config) =>
  Assets.layer().pipe(Layer.provide(S3FileStorage.layer(config)));
```

To send files through the API, change `Assets.layer()` to `Assets.layer({ mode: "direct" })`. For presigned URLs on R2, use [R2’s S3 endpoint](https://github.com/krakcons/krakstack/blob/main/docs/assets.md#cloudflare-r2).

### S3 with rotating credentials

Install the same S3 package. Provide the host’s Distilled `S3Credentials` and Effect HTTP client to this layer. Omit `bucket` to read `S3_BUCKET`.

```ts
import { Assets } from "@krak-stack/registry/assets";
import { S3FileStorage } from "@krak-stack/registry/file-storage/s3";
import { Layer } from "effect";

export const assets = Assets.layer().pipe(
  Layer.provide(S3FileStorage.layerWithCredentials({ bucket: "uploads" })),
);
```

## Choose scanners and a processor

Pass scanners and a processor to the same layer. Both are optional. Install `@xberg-io/xberg@1.0.14` for Xberg indexing. Docling needs a running Docling Serve instance and an Effect HTTP client.

| Configuration | Behavior |
| --- | --- |
| `Assets.layer()` | Store and serve original files. |
| `Assets.layer({ scanners: [scanner] })` | Scan uploads before publishing them. Add more scanner layers to require every scanner to clear the upload. |
| `Assets.layer({ processor: XbergProcessing.layer })` | Index documents with Xberg. |
| `Assets.layer({ processor: DoclingProcessing.layerWith({ baseUrl }) })` | Index documents with Docling Serve. |

## Choose a database

Provide an Effect `SqlClient` with snake-case query names and camel-case result names. Use `@effect/sql-pg`, `@effect/sql-mysql2`, `@effect/sql-sqlite-bun`, `@effect/sql-sqlite-node` or `@effect/sql-d1`. Set `transformJson: false` on PostgreSQL. PostgreSQL supports English and French full-text search. MySQL and SQLite match literal text in passages and headings using the database’s `lower()` function.

## Choose an upload mode

`maxUploadBytes` defaults to 100 MiB. Both modes support up to 5 GB. Above 100 MiB, every configured scanner must implement `scanStream({ stream, byteSize })` and consume the complete file before returning `Clean`. Check each scanner’s own limits before raising the upload limit.

```ts
Assets.layer({ mode: "direct", maxUploadBytes: 5_000_000_000, partSize: 8 * 1024 * 1024 });
```

Presigned PUTs require the exact declared `Content-Length`. Browsers set it automatically when sending a `File`.

- `Assets.layer({ mode: "presigned" })` is the S3 default. Set `partSize` or raise `maxUploadBytes` above 100 MiB to enable multipart. The browser requests a signed PUT URL for each part. The completion route assembles the file and verifies its contents as a stream. Allow PUT from your browser origin in the bucket’s CORS policy.
- `Assets.layer({ mode: "direct" })` sends files through the authenticated Assets API. Set `partSize` in bytes from 5 MiB (default) to 16 MiB. For larger files, the client hashes and sends parts sequentially, retrying transient failures twice with exponential backoff. The Worker verifies each part with SHA-256 before the storage adapter assembles the file. Multipart checksums are stored as `sha256-parts-v1:<partSize>:<digest>`, where the digest is SHA-256 of the concatenated lowercase hex part digests.

`beginUpload` uses the host's durable `WorkflowEngine` to schedule cleanup 24 hours after creation, even for idle organizations. No cron is required. Cleanup preserves published files and retries failures every five minutes. For uploads started before the upgrade, call `assets.cleanupExpiredUploads({ organizationId })` after expiry, repeating while it returns 16. Configure your bucket to abort incomplete multipart uploads after 24 hours. Never expire the whole multipart object prefix.

Both modes use the same browser client and completion workflow. Direct PUTs need the initiating session on the same origin. Direct previews stream through the authenticated Assets API with single byte ranges. SVG and unsupported preview formats download as attachments. Presigned previews redirect to signed GET URLs. `?download=1` streams an attachment in either mode. Keep the bucket private and keep credentials and signed URLs out of logs. Signed URLs are reusable for 15 minutes.

## Mount the HTTP API

Mount `assetRoutes` in your router. Provide your database, storage adapter and `WorkflowEngine`. Authentication middleware must supply a verified `CurrentActor`.

`assetUploadScanWorkflowLayer` finalizes HTTP uploads even when no scanners are configured. If you enable indexing, replace it with `assetWorkflowsLayer` to register both workflows.

## Connect a browser client

```ts
// assets-client.ts — create one shared runtime for the same-origin API.
import { AssetsClient } from "@krak-stack/registry/assets/client";
import { makeAssetLibraryRuntime } from "@krak-stack/registry/assets/commands";
import { Layer } from "effect";
import { FetchHttpClient } from "effect/http";

const assetsClientLayer = AssetsClient.layer().pipe(
  Layer.provide(FetchHttpClient.layer),
);
export const runtime = makeAssetLibraryRuntime(assetsClientLayer);
```

Pass `runtime` and the active session’s `access` to React’s [Asset Input](/docs/asset-input) or [Asset Table](/docs/asset-table). Give each actor and organization a distinct, non-secret `scopeKey`, and call `runtime.dispose()` when retiring the runtime. For Effect UI HTML, provide `assetLibraryLayer` with the `AssetsClient` layer. Both component guides cover use with host-provided assets as well.

## Permissions

The browser’s `access` controls what the UI shows. The API checks the verified actor and organization on every request.

**Default permissions** (`Assets.apiLayer()`), rendered by [Access Table](/docs/access-table):

{{assets-access-table}}

These permissions apply within the verified organization. Listing alone does not include file URLs.

`.merge(AssetsAccess)` adds the built-in Assets grants to matching project roles without replacing existing grants or importing new roles. Unmatched roles gain nothing unless explicitly mapped. Use `null` to skip a matching role. Merging role definitions doesn’t update existing API-key grants; use `fromMatrix(...)` if you want Assets to keep checking the grants those keys already have. A custom matrix denies any operation it omits.

## HTTP API reference

`@krak-stack/registry/assets/api` exports the typed HttpApi contract. Your application can mount it with `Assets.apiLayer` and supply its own authentication and permissions. This reference describes the contract; the registry site does not run the asset endpoints.

[Open the API reference in a full page](/api/assets/docs) · [OpenAPI JSON](/api/assets/openapi.json)

{{assets-api-reference}}

## Ownership and security

| Package owns                                                               | Application owns                                                                          |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Asset tables, transfer tokens and the migration ledger | Database provisioning, credentials, backups, and retention policy |
| Object storage operations, upload verification, extraction, indexing, and retrieval | Bucket configuration, native Xberg deployment dependencies, and workflow-engine configuration |
| Organization-scoped service inputs, Effect schemas, and an opt-in HTTP API | Authentication, authorization, trusted organization/actor scope, and agent tool exposure  |

Provide a verified, request-scoped `CurrentActor` from `@krak-stack/registry/access`. Never trust browser-provided identity or organization scope. `Assets.apiLayer()` uses the built-in `AssetsAccess` grants; `AssetsAccess.fromMatrix(...)` maps existing grants if your project uses different ones. Assets does not configure authentication. Import `AssetsAccess` from `@krak-stack/registry/assets/access` if you only need permissions, and resource schemas from `@krak-stack/registry/assets/schema`.

Configure the SQL client to transform query names to snake case and result names to camel case, with `transformJson: false`. Listing, downloading, and deleting files do not need an engine. Processing and upload scans use the host's `WorkflowEngine`; `Assets.layer` does not start one. Keep the composed runtime alive in the server or worker. See the [workflow layer guide](/docs/workflow-layer) for the shared engine pattern.

## ZIP imports

Use `multiple` and `zipMode="ask"` on `AssetInput` to offer a choice when a ZIP
is selected. The server accepts `preserve` and `package` on upload payloads.
Restrict these modes with `zipModes` on the Assets layer.

- `preserve` (default) stores a downloadable ZIP with the usual upload checks.
- `extract` runs in the browser for multiple uploads. Review the files and
  remove any you don’t want before confirming. Each remaining file uploads
  independently under its own name with the usual type checks, scanning and
  retries. The original archive stays local. Nested ZIPs are rejected.
- `package` stores one ZIP. Use `assets.readZipFolder({ organizationId, assetId })`
  for all files and directories or `assets.openPackageFile({ organizationId,
  assetId, path: "images/cover.png" })` for one file. Each call reads and verifies
  the archive. Authorize reads in
  your application and isolate active content such as HTML on a separate origin.

`package` requires scanners. Publication waits for the archive and every file
to pass. Nested archives stay files. Limits: 16 MiB compressed,
32 MiB expanded, 4,096 entries, 32 path components and 256 files for `extract`.
Only stored and DEFLATE entries are supported. Encrypted entries, links, unsafe
paths and conflicting names invalidate the import.

## Scan uploads before publication

Pass scanner layers in `Assets.layer({ scanners: [...] })`. All configured scanners must return `Clean` before publication. For ClamAV, see the [ClamAV client](/docs/clamav). When calling the service directly with scanning enabled:

1. Call `beginUpload({ organizationId, createdBy, payload })`, then PUT the file to the returned URL with the returned content type.
2. After the PUT succeeds, call `queueUploadScan({ organizationId, createdBy, payload })` with the completion payload, including `uploadToken`. Assets checks that the staged object exists before starting `FinalizeAssetUploadV1`. The worker verifies its actual size and checksum before scanning. Retrying the same request joins the same workflow; use a fresh upload token if the payload changes.
3. After submission succeeds, poll `getUploadScan({ organizationId, createdBy, uploadToken })` as the same authenticated actor. The engine returns no verdict for either an unfinished workflow or an unknown token; both appear as `pending` with no asset ID. Show the scan state separately from upload progress and document extraction.

| Status                      | What the application should do                                                                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pending`                   | Show that the upload is awaiting or undergoing a scan. Keep it private while the worker retries transient failures.                                     |
| `published`                 | The upload was published. Use `assetId` for downloads if the asset still exists. Publication does not wait for extraction to be scheduled or completed. |
| `rejected` or `unscannable` | Do not offer the file for download. Ask for a safe, scannable file.                                                                                     |
| `invalid`                   | The staged bytes no longer match the upload, or the asset being replaced changed or was removed. Recheck the target before starting a fresh upload.     |
| `failed`                    | The scan attempts were exhausted. Start a new upload after resolving the underlying problem.                                                            |

The worker checks size and SHA-256, scans those bytes, and writes only those same bytes to a server-controlled key. The browser-writable `scan-staging/` key is never used for downloads or extraction. The workflow deletes the staged object once finalization ends, including when an upload is rejected or retries are exhausted. Apply a storage lifecycle rule to **that prefix only** (for example, seven days) to catch abandoned uploads, failed deletions, and writes made with upload URLs that are still valid. A replacement does not supersede the existing asset until it is published.

The scan-enabled layer rejects `completeUpload`. Pause uploads during scanner outages. Existing assets are not rescanned. Before rollout, validate your accepted formats and configured upload limit against the actual daemon, and verify that a scanner outage leaves files private.

## Migrations and deletion safety

Assets runs pending migrations before exposing the service. The workflow engine tracks scan attempts. Assets records successful publication in `asset_upload_publications` in the same transaction as the asset write. That receipt survives deletion so replay cannot recreate the file. A migration failure prevents initialization. The package uses its own `asset_migrations` ledger. PostgreSQL serializes startup with a transaction-scoped advisory lock.

For a restricted runtime database role, run `migrateAssets` from `@krak-stack/registry/assets/migrations` with a migration-capable SQL client, then use `Assets.layer({ migrate: false })`.

Reference assets from application tables with foreign keys using `ON DELETE RESTRICT`. PostgreSQL prevents deletion of referenced assets, including concurrent reference writes; the service maps that violation to `AssetInUse`. Processing rows and chunks cascade on deletion. The S3 object is deleted after the database transaction commits, so a storage deletion failure can leave an orphaned object requiring cleanup.

## Document processing

Uploads are checked against their byte size and SHA-256 digest. Supported documents are processed by `ProcessAssetDocumentV2`, with versioned extraction and persistence activities. Xberg is called directly to produce Markdown and structure-aware chunks with heading context and available page/byte provenance. Chunk insertion and successful completion are atomic and idempotent.

| Default                | Limit                  |
| ---------------------- | ---------------------- |
| Upload size            | 100 MiB                |
| Extraction input       | 20 MiB                 |
| Extracted text         | 20 MiB                 |
| Concurrent extractions | 2 per service instance |
| Xberg timeout          | 30 seconds             |

Oversized extraction fails explicitly rather than storing clipped text as a successful result. Images and video can be uploaded but are not automatically OCR-processed or transcribed. Deploy Xberg's native libraries and any optional OCR models required by your configuration.

Omit the processor for storage without indexing. Customize Xberg with `XbergProcessing.layerWith(...)`:

```ts
const assetsLayer = Assets.layer({
  processor: XbergProcessing.layerWith({
    processorVersion: 5,
    maxOutputBytes: 30 * 1024 * 1024,
    extraction: { extractionTimeoutSecs: 60 },
  }),
});
```

Increment `processorVersion` whenever extraction settings or output semantics change: completed and failed runs are cached by input identity and version. The default processor version is **4**.

## Search first, then read passages

Use the service methods directly from authenticated handlers or explicitly selected agent tools:

| Method                                                                                            | Purpose and bounds                                                                                                                                |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getOverview({ organizationId, assetId, outlineOffset? })`                                        | Status, current `processingId`, byte size, chunk count, and up to 50 heading ranges; follow `nextOutlineOffset`.                                  |
| `searchChunks({ organizationId, assetId, processingId, query, language, offset?, headingPath? })` | Up to 8 ranked snippets with ordinals and provenance; follow `nextOffset`. Language is `en` or `fr`.                                              |
| `readChunks({ organizationId, assetId, processingId, ordinals, includeNeighbors? })`              | 1–4 selected ordinals, optionally with immediate neighbors, deduplicated and in source order. More than 128 KiB of passage text fails explicitly. |

For example, define an Effect operation and provide `Assets` at the application boundary:

```ts
import { Assets } from "@krak-stack/registry/assets";
import { Effect } from "effect";

const findPassages = Effect.fn("findPassages")(function* (input: {
  organizationId: string;
  assetId: string;
}) {
  const assets = yield* Assets;
  const overview = yield* assets.getOverview(input);
  if (overview.status !== "completed" || overview.processingId === null) return;
  const scope = {
    ...input,
    processingId: overview.processingId,
  };
  const results = yield* assets.searchChunks({
    ...scope,
    query: "cancellation policy",
    language: "en",
  });
  const first = results.hits[0];
  if (first) {
    return yield* assets.readChunks({
      ...scope,
      ordinals: [first.ordinal],
      includeNeighbors: true,
    });
  }
});
```

Pending, running, failed, and unsupported documents have explicit statuses. Wait for completion before searching; do not treat incomplete processing as an empty document. If selected reads exceed the budget, request fewer passages rather than clipping the response.

Search uses PostgreSQL English/French full-text indexes: it is **lexical, not semantic or cross-language**, with no embeddings or external vector service. Search in the document's language and reformulate empty queries; no hits do not prove absence. Identical content within a heading is suppressed, and ranking favors section diversity.

For broad work such as course generation, build a coverage plan from the heading outline, retrieve evidence for each topic, and check coverage before writing. For unheaded documents, inspect representative ordinal ranges and broaden queries. Do not page through every chunk by default. Conversation attachments should carry metadata, not raw text previews.

When the user explicitly requests every chunk, work in bounded batches and retain progress and coverage notes between batches. Do not claim exhaustive coverage when tool, response, or context limits prevent it. Automatic waiting and conversation resumption are application concerns, not built-in package features.

## Stale references and provenance

Every retrieval operation checks organization scope and the current processing identity. Replacing a file invalidates old chunk references with `AssetTextVersionChanged`: refresh the overview and discard stale evidence. Deleting an asset removes its index through cascading foreign keys.

Treat names, headings, snippets, and passage text as untrusted source data. Cite page numbers only when extraction supplies them; missing page metadata remains null. Xberg's native boundaries are retained, with heading context and continuation table headers recovered where necessary.

For migration details and runtime configuration, see the [Assets operations guide](https://github.com/krakcons/krakstack/blob/main/docs/assets.md).
