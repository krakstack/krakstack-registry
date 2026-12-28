## Description

`FileStorage` reads and writes private objects. Choose one adapter per bucket. Both adapters work with the same server code, including `saveReport` above. With [Assets](/docs/assets), the adapter also determines how the browser transfers files.

| Storage | Use when | Assets transfers |
| --- | --- | --- |
| Native Cloudflare R2 | A Worker has an `R2Bucket` binding | Direct only |
| S3 with static credentials | You have an access key and secret for AWS S3 or an S3-compatible endpoint | Presigned by default, direct optional |
| S3 with a credential provider | The host supplies or refreshes Distilled credentials | Presigned by default, direct optional |

**Direct** transfers pass through the authenticated Assets API. **Presigned** transfers use short-lived URLs to the bucket. For presigned URLs with Cloudflare R2, use its S3-compatible endpoint.

## Native Cloudflare R2

Bind a private bucket as `FILES` in your Worker. Install `@cloudflare/workers-types` as a development dependency. The binding supplies access to the bucket; no S3 keys or HTTP client are needed.

```ts
import { R2FileStorage, type R2Bucket } from "@krak-stack/registry/file-storage/r2";
import { Effect } from "effect";

export const writeReport = (env: { FILES: R2Bucket }) =>
  saveReport("reports/daily.txt", "Ready").pipe(
    Effect.provide(R2FileStorage.layer(env.FILES)),
  );
```

Reserve `asset-parts/` for temporary multipart ETags. R2 removes these records on completion or abort. A lifecycle rule on that prefix can clear leftovers after the upload lifetime. Keep published objects outside that rule.

## S3 with static credentials

Install `@distilled.cloud/s3@1.0.0-rc.24` on the server. Load credentials from server secrets. `S3FileStorage.layer` supplies the HTTP client.

```ts
import { S3FileStorage, type S3Config } from "@krak-stack/registry/file-storage/s3";
import { Effect } from "effect";

export const writeReport = (config: S3Config) =>
  saveReport("reports/daily.txt", "Ready").pipe(
    Effect.provide(S3FileStorage.layer(config)),
  );
```

Supply `bucketName`, `region`, `accessKeyId` and `secretAccessKey`. Include `sessionToken` for temporary credentials. Omit `endpoint` for AWS. For Cloudflare R2, use `region: "auto"` and `endpoint: "https://<account-id>.r2.cloudflarestorage.com"`.

## S3 with a credential provider

Install the same S3 package. Provide `S3Credentials` from your host and an Effect HTTP client. The adapter reads `S3_BUCKET` if you omit `bucket`. Provide `S3Endpoint` for a custom endpoint.

```ts
import { S3FileStorage } from "@krak-stack/registry/file-storage/s3";
import { Layer } from "effect";
import { FetchHttpClient } from "effect/http";

export const storage = S3FileStorage.layerWithCredentials({
  bucket: "reports",
}).pipe(Layer.provide(FetchHttpClient.layer));
```

`storage` still requires the host’s credential layer. See the [complete wiring example](https://github.com/krakcons/krakstack/blob/main/docs/assets.md#aws-or-an-s3-compatible-endpoint).

## Using storage directly

`get(key)` returns a byte stream or `null` if the object is missing. Use `exists(key)`, `size(key)` and `remove(key)` for metadata and deletion. Authorize access before using a key and isolate each tenant’s keys. Use a unique key for each multipart attempt.

For browser uploads, provide the chosen layer to `Assets.layer()`. Assets handles part verification, publication and downloads. You do not need a separate transfer service.
