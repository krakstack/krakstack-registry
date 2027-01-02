import { Effect, Layer, Schedule, Stream, Struct, type Context } from "effect";
import { HttpEffect, HttpServerResponse } from "effect/http";
import { WorkflowEngine } from "effect/workflow";
import {
  HttpApiBuilder,
  HttpApiError,
  type HttpApiEndpoint,
} from "effect/http-api";
import type { AssetsAuthorization } from "./access.js";
import { hasAssetPermission } from "./schema.js";
import { AssetsApi } from "./api.group.js";
import type { Assets } from "./index.js";
import { packageKey } from "./catalog.js";
import {
  AssetNotFound,
  AssetTextChunkInvalid,
  type AssetPermission,
  AssetUploadInvalid,
  type AssetUploadScanKey,
  type AssetUploadProgressSchema,
} from "./api.schema.js";

const requirePermission = Effect.fn("Assets.requirePermission")(function* (
  access: AssetsAuthorization,
  permission: AssetPermission,
) {
  const context = yield* access.resolve;
  if (!hasAssetPermission(context.permissions, permission))
    return yield* new HttpApiError.Forbidden();
  return context;
});

const storageError = () => new HttpApiError.InternalServerError();
const privateResponse = HttpEffect.appendPreResponseHandler((_, response) =>
  Effect.succeed(
    HttpServerResponse.setHeader(
      response,
      "cache-control",
      "private, no-store",
    ),
  ),
);
const assetFileUrl = (id: string) => `/api/assets/${id}/file`;
const inlineTypes = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/webm",
  "application/pdf",
  "text/plain",
  "text/vtt",
]);
const uploadError = (error: unknown) =>
  error instanceof AssetUploadInvalid ||
  error instanceof HttpApiError.Forbidden ||
  error instanceof HttpApiError.Unauthorized ||
  error instanceof AssetNotFound
    ? error
    : storageError();

const authorizedUpload = Effect.fnUntraced(function* (
  access: AssetsAuthorization,
  assets: typeof Assets.Service,
  { assetId, attemptId }: { assetId: string; attemptId?: string | undefined },
) {
  const { organizationId, actorId, permissions } = yield* access.resolve;
  if (
    !permissions.includes("create") &&
    !hasAssetPermission(permissions, "replace")
  )
    return yield* new HttpApiError.Forbidden();
  const key: typeof AssetUploadScanKey.Type = {
    organizationId,
    createdBy: actorId,
    uploadToken: (attemptId ?? assetId).toLowerCase(),
  };
  const notFound = () => new AssetNotFound({ assetId });
  const intent = yield* assets
    .getUploadIntent(key)
    .pipe(
      Effect.mapError((error) =>
        error._tag === "AssetUploadInvalid" ? notFound() : error,
      ),
    );
  if (
    attemptId === undefined
      ? intent.assetId !== undefined
      : intent.assetId?.toLowerCase() !== assetId.toLowerCase()
  )
    return yield* notFound();
  if (!hasAssetPermission(permissions, intent.assetId ? "replace" : "create"))
    return yield* new HttpApiError.Forbidden();
  return { key, intent };
});

type Endpoints =
  (typeof AssetsApi.groups.assets.endpoints)[keyof typeof AssetsApi.groups.assets.endpoints];
type Input<Name extends Endpoints["identifier"]> = Omit<
  HttpApiEndpoint.Request<Extract<Endpoints, { identifier: Name }>>,
  "endpoint" | "group"
>;
const handler = <Name extends Endpoints["identifier"], A, E, R>(
  _api: typeof AssetsApi,
  _group: "assets",
  _name: Name,
  run: (input: Input<NoInfer<Name>>) => Effect.Effect<A, E, R>,
) => run;

export const makeAssetsHandlers = (
  service: Context.Key<Assets, typeof Assets.Service>,
  access: AssetsAuthorization,
) => ({
  list: handler(AssetsApi, "assets", "list", ({ query }) =>
    Effect.gen(function* () {
      yield* privateResponse;
      const { organizationId, permissions } = yield* requirePermission(
        access,
        "list",
      );
      const assets = yield* Effect.service(service);
      const canRead = permissions.includes("read");
      const { items, stats } = yield* assets
        .query({ ...query, organizationId })
        .pipe(Effect.mapError(() => new HttpApiError.InternalServerError()));
      return {
        items: items.map(
          ({
            id,
            name,
            mimeType,
            byteSize,
            createdAt,
            updatedAt,
            objectKey,
          }) => ({
            id,
            name,
            mimeType,
            ...(objectKey.startsWith(packageKey(organizationId, ""))
              ? { isPackage: true }
              : {}),
            byteSize,
            createdAt,
            updatedAt,
            ...(canRead ? { url: assetFileUrl(id) } : {}),
          }),
        ),
        stats,
      };
    }),
  ),
  packageContents: handler(
    AssetsApi,
    "assets",
    "packageContents",
    ({ params }) =>
      Effect.gen(function* () {
        const { organizationId } = yield* requirePermission(access, "read");
        yield* privateResponse;
        const assets = yield* Effect.service(service);
        const folder = yield* assets
          .readZipFolder({ ...params, organizationId })
          .pipe(
            Effect.mapError((error) =>
              error._tag === "AssetNotFound" ? error : storageError(),
            ),
          );
        return folder.files.map((file) => file.path);
      }),
  ),
  file: handler(
    AssetsApi,
    "assets",
    "file",
    ({ params: { assetId }, query, request }) =>
      Effect.gen(function* () {
        const { organizationId } = yield* requirePermission(access, "read");
        const assets = yield* Effect.service(service);
        if (query.download || assets.mode === "direct") {
          const file = yield* assets
            .openFile({
              organizationId,
              assetId,
              range: request.headers["if-range"]
                ? undefined
                : request.headers.range,
            })
            .pipe(
              Effect.mapError((error) =>
                error._tag === "AssetNotFound" ? error : storageError(),
              ),
            );
          const headers = {
            "cache-control": "private, no-store",
            "accept-ranges": "bytes",
            "x-content-type-options": "nosniff",
            "cross-origin-resource-policy": "same-origin",
          };
          if (file.unsatisfiable)
            return HttpServerResponse.empty({
              status: 416,
              headers: {
                ...headers,
                "content-range": `bytes */${file.byteSize}`,
              },
            });
          const { name, body, part, byteSize, mimeType } = file;
          const inline = !query.download && inlineTypes.has(mimeType);
          const filename = encodeURIComponent(
            name.replace(/\p{Surrogate}/gu, "�"),
          ).replace(
            /['()*]/g,
            (character) =>
              `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
          );
          return HttpServerResponse.raw(body, {
            status: part ? 206 : 200,
            headers: {
              ...headers,
              "content-type": inline ? mimeType : "application/octet-stream",
              "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${filename}`,
              "content-length": String(
                part ? part.end - part.start + 1 : byteSize,
              ),
              ...(part
                ? {
                    "content-range": `bytes ${part.start}-${part.end}/${byteSize}`,
                  }
                : {}),
            },
          });
        }
        const { url } = yield* assets
          .download({ organizationId, assetId })
          .pipe(
            Effect.mapError((error) =>
              error._tag === "AssetNotFound"
                ? error
                : new HttpApiError.InternalServerError(),
            ),
          );
        return HttpServerResponse.redirect(url, {
          status: 302,
          headers: { "cache-control": "private, no-store" },
        });
      }),
  ),
  getAsset: handler(AssetsApi, "assets", "getAsset", ({ params, query }) =>
    Effect.gen(function* () {
      const { organizationId, permissions } = yield* access.resolve;
      const assets = yield* Effect.service(service);
      const { assetId } = params;
      const { attemptId, outlineOffset } = query;
      yield* privateResponse;
      const canRead = permissions.includes("read");
      const getDetails = () =>
        assets.getOverview({ organizationId, assetId, outlineOffset }).pipe(
          Effect.map((details) => ({
            ...Struct.omit(details, ["processingId"]),
            url: assetFileUrl(details.id),
          })),
        );
      if (attemptId === undefined && canRead) {
        const details = yield* getDetails().pipe(
          Effect.catchTag("AssetNotFound", () => Effect.void),
        );
        if (details) return details;
        if (!permissions.includes("create"))
          return yield* new AssetNotFound({ assetId });
      }
      const { key } = yield* authorizedUpload(access, assets, {
        assetId,
        attemptId,
      });
      const progress: typeof AssetUploadProgressSchema.Type =
        yield* assets.getUploadScan(key);
      const { status } = progress;
      // Publication may have committed since the first details lookup.
      if (status === "published" && attemptId === undefined && canRead)
        return yield* getDetails();
      return {
        assetId,
        ...(attemptId ? { attemptId } : {}),
        uploadStatus: status,
        ...(progress.phase ? { phase: progress.phase } : {}),
      };
    }).pipe(
      Effect.mapError((error) =>
        error._tag === "AssetNotFound" ||
        error._tag === "Forbidden" ||
        error._tag === "Unauthorized"
          ? error
          : storageError(),
      ),
    ),
  ),
  getAssetChunks: handler(
    AssetsApi,
    "assets",
    "getAssetChunks",
    ({ params, query }) =>
      Effect.gen(function* () {
        const { organizationId } = yield* requirePermission(access, "read");
        const assets = yield* Effect.service(service);
        const {
          ids,
          query: terms,
          language,
          offset,
          headingPath,
          includeNeighbors,
        } = query;
        if (
          (terms === undefined) === (ids === undefined) ||
          (ids &&
            (language !== undefined ||
              offset !== undefined ||
              headingPath !== undefined)) ||
          (terms !== undefined && includeNeighbors !== undefined)
        )
          return yield* new AssetTextChunkInvalid({
            message:
              "Use query for search or ids for reading chunks; do not mix their options",
          });
        yield* privateResponse;
        const scope = { ...params, organizationId };
        if (ids) {
          const { assetId, chunks } = yield* assets.readChunks({
            ...scope,
            ids,
            includeNeighbors,
          });
          return {
            assetId,
            chunks: chunks.map((chunk) => Struct.omit(chunk, ["processingId"])),
          };
        }
        if (terms === undefined)
          return yield* new AssetTextChunkInvalid({
            message: "Search terms are required",
          });
        const { assetId, hits, nextOffset } = yield* assets.searchChunks({
          ...scope,
          query: terms,
          language: language ?? "en",
          offset,
          headingPath,
        });
        return {
          assetId,
          hits: hits.map((hit) => Struct.omit(hit, ["processingId"])),
          nextOffset,
        };
      }).pipe(
        Effect.mapError((error) =>
          error._tag === "Forbidden" ||
          error._tag === "Unauthorized" ||
          error._tag === "AssetNotFound" ||
          error._tag === "AssetTextChunkInvalid" ||
          error._tag === "AssetTextVersionChanged"
            ? error
            : storageError(),
        ),
      ),
  ),
  getAssetUploadOptions: handler(
    AssetsApi,
    "assets",
    "getAssetUploadOptions",
    () =>
      Effect.gen(function* () {
        const { permissions } = yield* access.resolve;
        if (
          !permissions.includes("create") &&
          !hasAssetPermission(permissions, "replace")
        )
          return yield* new HttpApiError.Forbidden();
        return (yield* Effect.service(service)).uploadOptions;
      }),
  ),
  createAssetUpload: handler(
    AssetsApi,
    "assets",
    "createAssetUpload",
    ({ payload }) =>
      Effect.gen(function* () {
        const { organizationId, actorId } = yield* requirePermission(
          access,
          payload.assetId ? "replace" : "create",
        );
        const assets = yield* Effect.service(service);
        const { uploadToken, ...upload } = yield* assets
          .beginUpload({ organizationId, createdBy: actorId, payload })
          .pipe(
            Effect.mapError((error) =>
              error._tag === "AssetNotFound" ||
              error._tag === "AssetUploadInvalid"
                ? error
                : storageError(),
            ),
          );
        return {
          ...upload,
          assetId: payload.assetId ?? uploadToken,
          ...(payload.assetId ? { attemptId: uploadToken } : {}),
        };
      }),
  ),
  signAssetPart: handler(
    AssetsApi,
    "assets",
    "signAssetPart",
    ({ params, query }) =>
      Effect.gen(function* () {
        const assets = yield* Effect.service(service);
        const { key } = yield* authorizedUpload(access, assets, {
          assetId: params.assetId,
          attemptId: query.attemptId,
        });
        return yield* assets.signPart({ key, partNumber: query.partNumber });
      }).pipe(Effect.mapError(uploadError)),
  ),
  putAssetUpload: handler(
    AssetsApi,
    "assets",
    "putAssetUpload",
    ({ params, query, request, payload }) =>
      Effect.gen(function* () {
        const assets = yield* Effect.service(service);
        const { organizationId, actorId } = yield* requirePermission(
          access,
          query.attemptId ? "replace" : "create",
        );
        yield* assets.putUpload({
          key: {
            organizationId,
            createdBy: actorId,
            uploadToken: (query.attemptId ?? params.assetId).toLowerCase(),
          },
          assetId: query.attemptId ? params.assetId : undefined,
          partNumber: query.partNumber,
          contentType:
            request.headers["content-type"]
              ?.split(";")[0]
              ?.trim()
              .toLowerCase() ?? "",
          contentLength: request.headers["content-length"],
          body: payload.pipe(
            Stream.mapError(
              () => new AssetUploadInvalid({ message: "Upload too large" }),
            ),
          ),
        });
      }).pipe(Effect.mapError(uploadError)),
  ),
  completeAssetUpload: handler(
    AssetsApi,
    "assets",
    "completeAssetUpload",
    ({ params: { assetId }, query: { attemptId } }) =>
      Effect.gen(function* () {
        const assets = yield* Effect.service(service);
        const { key, intent } = yield* authorizedUpload(access, assets, {
          assetId,
          attemptId,
        });
        const progress: typeof AssetUploadProgressSchema.Type =
          yield* assets.queueUploadScan({
            organizationId: key.organizationId,
            createdBy: key.createdBy,
            payload: { ...intent, uploadToken: key.uploadToken },
          });
        const toState = (progress: typeof AssetUploadProgressSchema.Type) => ({
          assetId,
          ...(attemptId ? { attemptId } : {}),
          uploadStatus: progress.status,
          ...(progress.phase ? { phase: progress.phase } : {}),
        });
        const workflow = yield* Effect.context<WorkflowEngine.WorkflowEngine>();
        yield* HttpEffect.appendPreResponseHandler((_, response) =>
          Effect.succeed(
            response.pipe(
              HttpServerResponse.setHeader(
                "cache-control",
                "private, no-store, no-transform",
              ),
              HttpServerResponse.setHeader("x-accel-buffering", "no"),
            ),
          ),
        );
        const initial = Stream.succeed(toState(progress));
        if (progress.status !== "pending") return initial;
        return initial.pipe(
          Stream.concat(
            Stream.fromEffectSchedule(
              assets
                .getUploadScan(key)
                .pipe(
                  Effect.provideContext(workflow),
                  Effect.mapError(storageError),
                  Effect.map(toState),
                ),
              Schedule.spaced("1 second"),
            ),
          ),
          Stream.changesWith(
            (a, b) => a.uploadStatus === b.uploadStatus && a.phase === b.phase,
          ),
          Stream.takeUntil(({ uploadStatus }) => uploadStatus !== "pending"),
        );
      }).pipe(Effect.mapError(uploadError)),
  ),
  renameAsset: handler(
    AssetsApi,
    "assets",
    "renameAsset",
    ({ params, payload }) =>
      Effect.gen(function* () {
        const { organizationId } = yield* requirePermission(access, "rename");
        const assets = yield* Effect.service(service);
        yield* assets
          .rename({ ...params, ...payload, organizationId })
          .pipe(
            Effect.mapError((error) =>
              error._tag === "AssetNotFound" ? error : storageError(),
            ),
          );
      }),
  ),
  deleteAssets: handler(AssetsApi, "assets", "deleteAssets", ({ payload }) =>
    Effect.gen(function* () {
      const { organizationId } = yield* requirePermission(access, "delete");
      const assets = yield* Effect.service(service);
      const results = yield* Effect.forEach(
        Array.from(new Set(payload.ids)),
        (assetId) =>
          assets.remove({ organizationId, assetId }).pipe(
            Effect.map(({ id }) => ({ _tag: "Deleted" as const, id })),
            Effect.catchTags({
              AssetInUse: ({ assetId: id }) =>
                Effect.succeed({
                  _tag: "Failed" as const,
                  id,
                  reason: "in_use" as const,
                }),
              AssetNotFound: ({ assetId: id }) =>
                Effect.succeed({
                  _tag: "Failed" as const,
                  id,
                  reason: "not_found" as const,
                }),
            }),
          ),
        { concurrency: 4 },
      ).pipe(Effect.mapError(storageError));
      return {
        deletedIds: results.flatMap((result) =>
          result._tag === "Deleted" ? [result.id] : [],
        ),
        failures: results.flatMap((result) =>
          result._tag === "Failed"
            ? [{ id: result.id, reason: result.reason }]
            : [],
        ),
      };
    }),
  ),
});

export const makeAssetsApiLayer = (
  service: Context.Key<Assets, typeof Assets.Service>,
  access: AssetsAuthorization,
) => {
  const h = makeAssetsHandlers(service, access);
  const handlers = HttpApiBuilder.group(AssetsApi, "assets", (group) =>
    group.handleAll(h),
  );
  return HttpApiBuilder.layer(AssetsApi).pipe(Layer.provide(handlers));
};
