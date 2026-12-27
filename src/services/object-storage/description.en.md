## Description

Use `ObjectStorage` directly in a job, API or application service. Only the host selects the adapter. Private reads and writes require neither Assets nor SQL.

## Write a file

```ts
import { ObjectStorage } from "@krak-stack/registry/object-storage";
import { Effect } from "effect";

const save = (key: string, bytes: Uint8Array) =>
  ObjectStorage.use(files => files.put(key, bytes, "text/plain"));

const example = save("reports/demo.txt", new TextEncoder().encode("hello"))
  .pipe(Effect.provide(ObjectStorage.layerMemory));
```

`get(key)` returns an Effect byte stream or `null`. `exists(key)` checks metadata. `remove(key)` deletes the object. In tests, provide the memory layer around the entire program so reads and writes share a store.

## Bind an Effect client

With [Alchemy](https://alchemy.run/workerd/r2), declare `Uploads` in your stack and provide `Workerd.R2.ReadWriteBucketBinding` in the Worker. Acquire the bucket in that scope:

```ts
import * as Workerd from "@alchemy.run/workerd";

const storage = ObjectStorage.layerBinding(
  Workerd.R2.ReadWriteBucket(Uploads),
);
```

For an acquired client, use `ObjectStorage.layerBucket(bucket)`. The `ObjectBucket` contract expects Effect operations: `get(key)` returns `{ body }` with an Effect byte stream or `null`, `head(key)` returns metadata or `null`, and `put(key, bytes)` and `delete(key)` perform writes. This adapter forwards bytes only. Provide any required services when building the layer.

## Other adapters

- **Native Worker binding:** import `layerR2` from `@krak-stack/registry/object-storage/r2` and provide `layerR2(env.FILES)`. No credentials are required.
- **S3:** install `@distilled.cloud/s3@1.0.0-rc.24`. Import `layerS3` from `@krak-stack/registry/object-storage/s3`. Supply `layerS3({ bucket: "reports" })` with the SDK credentials and Effect HTTP client layers. The bucket defaults to `S3_BUCKET`. Configure the SDK endpoint for compatible providers.
- **Assets:** import `Assets` and `AssetStorage` from `@krak-stack/registry/assets/bound`. Provide `AssetStorage.layerFromStorage({ bucketId: "uploads", transferPath: "/files" })` with `ObjectStorage` and the Assets SQL client. For native streaming PUTs, use `makeR2Binding` from the same entry point.

## Expiring links

Add `ObjectTransfers` only when clients need HTTP access. Provide an Effect SQL driver as `database` and the chosen storage layer as `storage`:

```ts
import { ObjectTransfers } from "@krak-stack/registry/object-transfers";
import { Layer } from "effect";

const transfers = ObjectTransfers.layer({
  bucketId: "reports",
  table: "report_transfers",
  transferPath: "/reports/files",
}).pipe(Layer.provide(storage), Layer.provide(database));

const handle = (request: Request) =>
  ObjectTransfers.use(files => files.handleTransfer(request));
```

Provide `transfers` to the server that runs `handle` once per application or binding scope. It creates the table and a migration ledger. For SQLite clients that only support atomic batches, set `sqliteTransactions: "atomic-batch"`.

Authorize the caller, then call `files.url("PUT", { objectKey, mimeType, byteSize, checksum })` with a fresh tenant-scoped key and a SHA-256 hex digest. Use `"GET"` for downloads. Mount the handler at the configured path. Give every bucket a stable unique `bucketId`, table and route. Changing the ID or path invalidates existing links.

Links expire after 15 minutes. Redact tokens from logs. PUT requires matching content type and length. Run the handler outside SQL transactions (otherwise PUT returns 409). Once claimed, a PUT link cannot be reused, even after a failed write. Generic PUTs buffer the declared size for verification; set a limit that fits concurrent requests.
