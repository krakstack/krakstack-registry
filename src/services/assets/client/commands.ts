import {
  Effect,
  Layer,
  ManagedRuntime,
  Schedule,
  Schema,
  Stream,
} from "effect";
import { Digest } from "effect/crypto";
import { Command, Query } from "effect/ui";
import { AssetsClient } from "./index.js";
import {
  AssetLibraryActions,
  AssetList,
  type AssetLibraryRuntime,
} from "./library.js";
import { assetListLayer } from "./queries.js";
import {
  assetFileMimeType,
  assetUploadMimeTypes,
  type ZipMode,
} from "../schema.js";
import {
  AssetDeleteResultSchema,
  AssetUploadInvalid,
  AssetIdsPayloadSchema,
  AssetUploadTargetSchema,
  AssetUploadStateSchema,
  AssetUploadSizeSchema,
} from "../api.schema.js";

export const fileMimeType = assetFileMimeType;

class AssetTransferFailed extends Schema.TaggedError<
  AssetTransferFailed,
  { readonly brand: unique symbol }
>()("AssetTransferFailed", { status: Schema.optionalKey(Schema.Int) }) {}

const retryPart = (put: Effect.Effect<void, AssetTransferFailed>) =>
  Effect.retry(put, {
    times: 2,
    schedule: Schedule.exponential("500 millis"),
    while: ({ status }: AssetTransferFailed) =>
      status === 0 ||
      status === 408 ||
      status === 429 ||
      (status !== undefined && status >= 500 && status < 600),
  });

const hashBlob = (blob: Blob) =>
  Effect.tryPromise({
    try: () => blob.arrayBuffer(),
    catch: () => new AssetTransferFailed(),
  }).pipe(
    Effect.flatMap((buffer) =>
      Digest.Digest.use((d) =>
        d.digestHex(Digest.sha256, new Uint8Array(buffer)),
      ),
    ),
  );

export const uploadAsset = Effect.fn("Assets.uploadAsset")(function* (
  file: File,
  onProgress: (percent: number) => void,
  assetId?: string,
  zipMode?: ZipMode,
) {
  // Reject before allocating a buffer or asking the server for a signed URL.
  const byteSize = yield* Schema.decodeEffect(AssetUploadSizeSchema)(file.size);
  const mimeType = fileMimeType(file);
  if (!assetUploadMimeTypes.has(mimeType))
    return yield* new AssetUploadInvalid({ message: "Unsupported file type" });
  const client = yield* AssetsClient;
  const options = yield* client.assets.getAssetUploadOptions();
  if (
    mimeType === "application/zip" &&
    !(options.zipModes ?? ["preserve"]).includes(zipMode ?? "preserve")
  )
    return yield* new AssetUploadInvalid({
      message: "ZIP mode is unavailable",
    });
  if (byteSize > options.maxUploadBytes)
    return yield* new AssetUploadInvalid({
      message: `File exceeds ${options.maxUploadBytes} bytes`,
    });
  const size = options.partSize ?? byteSize;
  const parts = Array.from({ length: Math.ceil(byteSize / size) }, (_, i) =>
    file.slice(i * size, (i + 1) * size),
  );
  const partChecksums =
    parts.length > 1
      ? yield* Effect.forEach(parts, hashBlob, { concurrency: 1 }).pipe(
          Effect.provide(Digest.layerWebCrypto),
        )
      : undefined;
  const checksum = yield* hashBlob(
    partChecksums ? new Blob([partChecksums.join("")]) : file,
  ).pipe(Effect.provide(Digest.layerWebCrypto));
  const payload = {
    name: file.name,
    mimeType,
    byteSize,
    checksum,
    ...(partChecksums ? { partChecksums } : {}),
    ...(assetId ? { assetId } : {}),
    ...(mimeType === "application/zip" && zipMode ? { zipMode } : {}),
  };
  const upload = yield* client.assets.createAssetUpload({ payload });
  if (upload.partSize !== (partChecksums ? size : undefined))
    return yield* new AssetTransferFailed();
  for (const [index, part] of parts.entries()) {
    const separator = upload.uploadUrl.includes("?") ? "&" : "?";
    const url = upload.presignedParts
      ? (yield* client.assets.signAssetPart({
          params: { assetId: upload.assetId },
          query: {
            partNumber: index + 1,
            ...(upload.attemptId ? { attemptId: upload.attemptId } : {}),
          },
        })).url
      : upload.partSize
        ? `${upload.uploadUrl}${separator}partNumber=${index + 1}`
        : upload.uploadUrl;
    const put = Effect.callback<void, AssetTransferFailed>((resume) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", url);
      if (upload.partSize) xhr.timeout = 5 * 60_000;
      xhr.setRequestHeader("Content-Type", upload.contentType);
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0)
          onProgress(
            Math.round(((index * size + event.loaded) / byteSize) * 100),
          );
      };
      xhr.onload = () =>
        resume(
          xhr.status >= 200 && xhr.status < 300
            ? Effect.void
            : Effect.fail(new AssetTransferFailed({ status: xhr.status })),
        );
      xhr.onerror = xhr.ontimeout = () =>
        resume(Effect.fail(new AssetTransferFailed({ status: 0 })));
      xhr.onabort = () => resume(Effect.fail(new AssetTransferFailed()));
      xhr.send(part);
      return Effect.sync(() => xhr.abort());
    });
    yield* upload.partSize ? put.pipe(retryPart) : put;
  }
  return {
    assetId: upload.assetId,
    ...(upload.attemptId ? { attemptId: upload.attemptId } : {}),
  };
});

export type StagedAssetUpload = Effect.Success<ReturnType<typeof uploadAsset>>;

const publication = Effect.fn("Assets.publishAsset")(function* (
  { assetId, attemptId }: typeof AssetUploadTargetSchema.Type,
  onMalwareCheck?: () => void,
) {
  const client = yield* AssetsClient;
  const request = {
    params: { assetId },
    query: attemptId ? { attemptId } : {},
  };
  const report = (result: typeof AssetUploadStateSchema.Type) =>
    Effect.sync(() => {
      if (result.phase === "scanning-malware") onMalwareCheck?.();
    });
  const events = yield* client.assets.completeAssetUpload(request);
  const terminal = yield* events.pipe(
    Stream.tap(report),
    Stream.filter(({ uploadStatus }) => uploadStatus !== "pending"),
    Stream.runHead,
  );
  return yield* Effect.fromOption(terminal).pipe(
    Effect.mapError(() => new AssetTransferFailed()),
  );
}, Effect.timeout("40 minutes"));

export const publishAsset = (
  payload: typeof AssetUploadTargetSchema.Type,
  onMalwareCheck?: () => void,
) =>
  publication(payload, onMalwareCheck).pipe(
    Effect.tap(({ uploadStatus }) =>
      uploadStatus === "published" ? AssetList.invalidate() : Effect.void,
    ),
  );

export const deleteAssets = (ids: readonly string[]) =>
  AssetsClient.use((client) =>
    client.assets.deleteAssets({ payload: { ids } }),
  ).pipe(
    Effect.tap(({ deletedIds }) =>
      deletedIds.length > 0 ? AssetList.invalidate() : Effect.void,
    ),
    // A failed response may follow one or more committed deletes.
    Effect.tapError(() => AssetList.invalidate()),
  );

const CommandError = Schema.Literal("unavailable");

export class PublishAsset extends Command.Service<PublishAsset>()(
  "@krak-stack/assets/PublishAsset",
  {
    args: AssetUploadTargetSchema,
    success: AssetUploadStateSchema,
    error: CommandError,
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* AssetsClient;
      return (payload: typeof AssetUploadTargetSchema.Type) =>
        publishAsset(payload).pipe(
          Effect.provideService(AssetsClient, client),
          Effect.mapError(() => "unavailable"),
        );
    }),
  );
}

export class DeleteAssets extends Command.Service<DeleteAssets>()(
  "@krak-stack/assets/DeleteAssets",
  {
    args: AssetIdsPayloadSchema,
    success: AssetDeleteResultSchema,
    error: CommandError,
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* AssetsClient;
      return ({ ids }: typeof AssetIdsPayloadSchema.Type) =>
        deleteAssets(ids).pipe(
          Effect.provideService(AssetsClient, client),
          Effect.mapError(() => "unavailable"),
        );
    }),
  );
}

export const assetLibraryLayer = Layer.merge(
  assetListLayer,
  Layer.effect(
    AssetLibraryActions,
    Effect.gen(function* () {
      const client = yield* AssetsClient;
      return AssetLibraryActions.of({
        packageContents: (assetId) =>
          client.assets
            .packageContents({ params: { assetId } })
            .pipe(Effect.mapError(() => "unavailable" as const)),
        upload: (file, progress, replaceId, zipMode) =>
          uploadAsset(file, progress, replaceId, zipMode).pipe(
            Effect.provideService(AssetsClient, client),
          ),
        publish: (upload, onMalwareCheck) =>
          publishAsset(upload, onMalwareCheck).pipe(
            Effect.provideService(AssetsClient, client),
            Effect.map(({ assetId, uploadStatus }) =>
              uploadStatus === "published"
                ? { status: "published", assetId }
                : {
                    status: "rejected",
                    reason: uploadStatus === "rejected" ? "rejected" : "failed",
                  },
            ),
          ),
        remove: (ids) =>
          deleteAssets(ids).pipe(Effect.provideService(AssetsClient, client)),
        rename: (assetId, name) =>
          client.assets
            .renameAsset({ params: { assetId }, payload: { name } })
            .pipe(Effect.tap(() => AssetList.invalidate())),
      });
    }),
  ),
);

export const makeAssetLibraryRuntime = (
  clientLayer: Layer.Layer<AssetsClient>,
): AssetLibraryRuntime & { readonly dispose: () => Promise<void> } => {
  const runtime = ManagedRuntime.make(
    assetLibraryLayer.pipe(
      Layer.provide(clientLayer),
      Layer.merge(Query.layer()),
    ),
  );
  return {
    layer: Layer.effectContext(Effect.promise(() => runtime.context())),
    runPromise: runtime.runPromise,
    dispose: runtime.dispose,
  };
};
