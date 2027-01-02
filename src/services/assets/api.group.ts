import { Schema } from "effect";
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiError,
  HttpApiGroup,
  HttpApiSchema,
  OpenApi,
} from "effect/http-api";
import { registryVersion } from "../../index.js";
import { AssetPackagePaths, assetUploadMimeTypes } from "./schema.js";
import {
  assetMaxPartBytes,
  AssetUploadOptions,
  AssetPartNumber,
  AssetPartUrl,
  AssetListSchema,
  AssetListQuerySchema,
  AssetDeleteResultSchema,
  AssetIdsPayloadSchema,
  AssetNotFound,
  AssetDetailsSchema,
  AssetChunksQuerySchema,
  AssetChunksResponseSchema,
  AssetParamsSchema,
  AssetRenamePayloadSchema,
  AssetTextChunkInvalid,
  AssetTextVersionChanged,
  AssetUploadInvalid,
  AssetUploadPayloadSchema,
  AssetUploadAttemptQuery,
  AssetUploadStartSchema,
  AssetUploadStateSchema,
} from "./api.schema.js";

const internal = HttpApiError.InternalServerError;
const accessErrors = [HttpApiError.Unauthorized, HttpApiError.Forbidden];
const chunkErrors = [
  ...accessErrors,
  AssetNotFound,
  AssetTextChunkInvalid,
  AssetTextVersionChanged,
  internal,
] as const;

export const AssetsApiGroup = HttpApiGroup.make("assets")
  .annotateMerge(
    OpenApi.annotations({
      title: "Assets",
      description:
        "Manage organization files and retrieve text from processed documents.",
    }),
  )
  .add(
    HttpApiEndpoint.get("list", "/assets", {
      query: AssetListQuerySchema,
      success: AssetListSchema,
      error: [...accessErrors, internal],
    }).annotateMerge(
      OpenApi.annotations({
        summary: "List assets",
        description:
          "Requires list access. Search filters filenames, not document text. There is no pagination. Stats cover the whole organization regardless of filters. File URLs are included only with read access.",
      }),
    ),
    HttpApiEndpoint.get("packageContents", "/assets/:assetId/contents", {
      params: AssetParamsSchema,
      success: AssetPackagePaths,
      error: [...accessErrors, AssetNotFound, internal],
    }).annotateMerge(
      OpenApi.annotations({
        summary: "List package files",
        description:
          "Requires read access. Returns relative file paths from a verified ZIP package.",
      }),
    ),
    HttpApiEndpoint.get("file", "/assets/:assetId/file", {
      params: AssetParamsSchema,
      query: Schema.Struct({
        download: Schema.optionalKey(Schema.Literal("1")),
        v: Schema.optionalKey(
          Schema.String.check(Schema.isPattern(/^-?\d{1,16}$/)),
        ),
      }).annotate({ identifier: "AssetFileQuery" }),
      success: [
        HttpApiSchema.Empty(302),
        HttpApiSchema.StreamUint8Array({
          contentType: ["application/octet-stream", ...assetUploadMimeTypes],
        }),
      ],
      error: [
        ...accessErrors,
        AssetNotFound,
        HttpApiSchema.Empty(416),
        internal,
      ],
    }).annotateMerge(
      OpenApi.annotations({
        summary: "Open an asset file",
        // Effect allows one stream success schema. Browsers also request partial content.
        transform: (operation) => ({
          ...operation,
          responses: {
            ...operation.responses,
            206: {
              ...operation.responses[200],
              description: "Partial content (single byte range)",
            },
          },
        }),
        description:
          "Requires read access. Direct mode streams previews with single byte ranges. Presigned mode redirects previews to a temporary signed URL. Add download=1 for a streamed attachment in either mode. The optional v parameter separates browser thumbnail cache entries; it does not select a historical file.",
      }),
    ),
    HttpApiEndpoint.get("getAsset", "/assets/:assetId", {
      params: AssetParamsSchema,
      query: Schema.Struct({
        ...AssetUploadAttemptQuery.fields,
        outlineOffset: Schema.optionalKey(
          Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100000 })),
        ),
      }).annotate({ identifier: "AssetDetailsQuery" }),
      success: Schema.Union([AssetDetailsSchema, AssetUploadStateSchema]),
      error: [...accessErrors, AssetNotFound, internal],
    }).annotateMerge(
      OpenApi.annotations({
        summary: "Get asset details or upload status",
        description:
          "Returns details for a published asset with read access. Before publication the initiating actor can see uploadStatus. Pass attemptId to check a replacement without changing the published asset. Use nextOutlineOffset to continue the outline.",
      }),
    ),
    HttpApiEndpoint.get("getAssetChunks", "/assets/:assetId/chunks", {
      params: AssetParamsSchema,
      query: AssetChunksQuerySchema,
      success: AssetChunksResponseSchema,
      error: chunkErrors,
    }).annotateMerge(
      OpenApi.annotations({
        summary: "Search or read document chunks",
        description:
          "Requires read access. Use query to get up to eight keyword-search hits in English or French, or repeat ids to read one to four exact chunks. Do not mix the modes. Search resolves the current index automatically; stale or mismatched chunk IDs return 409. Use nextOffset for more hits.",
      }),
    ),
    HttpApiEndpoint.get("getAssetUploadOptions", "/assets/upload/options", {
      success: AssetUploadOptions,
      error: accessErrors,
    }).annotateMerge(
      OpenApi.annotations({
        summary: "Get upload limits and multipart size",
        description:
          "Read the upload limits and part size before splitting a file for upload.",
      }),
    ),
    HttpApiEndpoint.post("createAssetUpload", "/assets", {
      payload: AssetUploadPayloadSchema,
      success: AssetUploadStartSchema,
      error: [...accessErrors, AssetNotFound, AssetUploadInvalid, internal],
    }).annotateMerge(
      OpenApi.annotations({
        summary: "Start an asset upload",
        description:
          "Requires create access, or replace or update access for replacements. When partSize is present, send numbered parts starting at 1. For presignedParts, request a signed URL per part. Otherwise PUT to uploadUrl with partNumber in the query. Complete after all PUTs succeed.",
      }),
    ),
    HttpApiEndpoint.post("signAssetPart", "/assets/:assetId/upload/part", {
      params: AssetParamsSchema,
      query: Schema.Struct({
        ...AssetUploadAttemptQuery.fields,
        partNumber: AssetPartNumber,
      }).annotate({ identifier: "SignAssetPartQuery" }),
      success: AssetPartUrl,
      error: [...accessErrors, AssetNotFound, AssetUploadInvalid, internal],
    }).annotateMerge(
      OpenApi.annotations({
        summary: "Sign one multipart PUT for the initiating actor",
        description:
          "Request a signed URL for the specified part of an existing upload.",
      }),
    ),
    HttpApiEndpoint.put("putAssetUpload", "/assets/:assetId/upload", {
      params: AssetParamsSchema,
      query: Schema.Struct({
        ...AssetUploadAttemptQuery.fields,
        partNumber: Schema.optionalKey(AssetPartNumber),
      }).annotate({ identifier: "AssetUploadPartQuery" }),
      payload: HttpApiSchema.StreamUint8Array({
        contentType: [...assetUploadMimeTypes],
        maxBytes: assetMaxPartBytes,
      }),
      success: HttpApiSchema.NoContent,
      error: [...accessErrors, AssetNotFound, AssetUploadInvalid, internal],
    }).annotateMerge(
      OpenApi.annotations({
        summary: "Stage file bytes in direct upload mode",
        description:
          "PUT the file or one numbered part with the initiating session. Keep attemptId for replacements. Send parts in order; only the last may be shorter than partSize. The last PUT completes S3 assembly. Finalization verifies the full size and SHA-256.",
      }),
    ),
    HttpApiEndpoint.post("completeAssetUpload", "/assets/:assetId/complete", {
      params: AssetParamsSchema,
      query: AssetUploadAttemptQuery,
      success: HttpApiSchema.StreamSse({
        data: AssetUploadStateSchema,
        error: internal,
        // Bun hosts can close an idle response after 10 seconds.
        keepAlive: "5 seconds",
      }),
      error: [...accessErrors, AssetNotFound, AssetUploadInvalid, internal],
    }).annotateMerge(
      OpenApi.annotations({
        summary: "Finalize an upload and stream its progress",
        description:
          "Call after the PUT succeeds. Requires the initiating actor and permission to create or replace the asset. Pass attemptId for replacements. Streams the current status and subsequent changes, then closes after a terminal status.",
      }),
    ),
    HttpApiEndpoint.patch("renameAsset", "/assets/:assetId", {
      params: AssetParamsSchema,
      payload: AssetRenamePayloadSchema,
      success: HttpApiSchema.NoContent,
      error: [...accessErrors, AssetNotFound, internal],
    }).annotateMerge(
      OpenApi.annotations({
        summary: "Rename an asset",
        description:
          "Requires rename or update access. Changes the name without replacing the file.",
      }),
    ),
    HttpApiEndpoint.delete("deleteAssets", "/assets", {
      payload: AssetIdsPayloadSchema,
      success: AssetDeleteResultSchema,
      error: [...accessErrors, internal],
    }).annotateMerge(
      OpenApi.annotations({
        summary: "Delete assets",
        description:
          "Requires delete access. Returns deleted IDs and per-asset failures. Referenced assets are not deleted.",
      }),
    ),
  );

export const AssetsApi = HttpApi.make("AssetsApi")
  .annotate(OpenApi.Title, "Assets API")
  .annotate(
    OpenApi.Description,
    "Upload files, manage assets and retrieve document content.",
  )
  .annotate(OpenApi.Version, registryVersion)
  .add(AssetsApiGroup)
  .prefix("/api");
