import {
  Effect,
  Layer,
  ManagedRuntime,
  Schedule,
  Schema,
  Stream,
} from "effect";
import { Digest } from "effect/crypto";
import { AssetsClient } from "./index.js";
import {
  AssetLibraryActions,
  type AssetStagedUpload,
  refreshPublishedAssets,
  PackageContents,
  RenameAsset,
  DeleteAssets,
  type AssetLibraryRuntime,
} from "./library.js";
export { RenameAsset, DeleteAssets } from "./library.js";
import { assetListLayer } from "./queries.js";
import {
  assetFileMimeType,
  assetUploadMimeTypes,
  type ZipMode,
} from "../schema.js";
import { AssetUploadInvalid, AssetUploadSizeSchema } from "../api.schema.js";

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

// UiHttpApi does not support SSE responses. Consume progress until a terminal
// verdict arrives, then refresh only the originating scope on publication.
export const publishAsset = Effect.fn("Assets.publishAsset")(function* (
  { assetId, attemptId, scopeKey }: AssetStagedUpload,
  onMalwareCheck?: () => void,
) {
  const client = yield* AssetsClient;
  const request = {
    params: { assetId },
    query: attemptId ? { attemptId } : {},
  };
  const events = yield* client.assets.completeAssetUpload(request);
  const terminal = yield* events.pipe(
    Stream.tap(({ phase }) =>
      Effect.sync(() => {
        if (phase === "scanning-malware") onMalwareCheck?.();
      }),
    ),
    Stream.filter(({ uploadStatus }) => uploadStatus !== "pending"),
    Stream.runHead,
  );
  const result = yield* Effect.fromOption(terminal).pipe(
    Effect.mapError(() => new AssetTransferFailed()),
  );
  if (result.uploadStatus === "published")
    yield* refreshPublishedAssets(scopeKey);
  return result;
}, Effect.timeout("40 minutes"));

export const assetLibraryLayer = Layer.mergeAll(
  assetListLayer,
  PackageContents.layer,
  RenameAsset.layer,
  DeleteAssets.layer,
  Layer.effect(
    AssetLibraryActions,
    Effect.gen(function* () {
      const client = yield* AssetsClient;
      return AssetLibraryActions.of({
        upload: ({ file, progress, scopeKey, replaceId, zipMode }) =>
          uploadAsset(file, progress, replaceId, zipMode).pipe(
            Effect.provideService(AssetsClient, client),
            Effect.map((target) => ({ ...target, scopeKey })),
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
      });
    }),
  ),
);

export const makeAssetLibraryRuntime = (
  clientLayer: Layer.Layer<AssetsClient>,
): AssetLibraryRuntime & { readonly dispose: () => Promise<void> } => {
  const runtime = ManagedRuntime.make(
    assetLibraryLayer.pipe(Layer.provide(clientLayer)),
  );
  return {
    layer: Layer.effectContext(Effect.promise(() => runtime.context())),
    runPromise: runtime.runPromise,
    dispose: runtime.dispose,
  };
};
