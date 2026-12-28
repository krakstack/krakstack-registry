import { Schema, SchemaGetter, Struct } from "effect";
import {
  AssetListItemSchema,
  AssetListQuerySchema,
  AssetNameSchema,
  AssetPermissionSchema,
  AssetZipMode,
} from "./schema.js";

export {
  AssetZipMode,
  type ZipMode,
  AssetListItemSchema,
  AssetListQuerySchema,
  AssetListSchema,
  AssetPermissionSchema,
  AssetStatsSchema,
} from "./schema.js";

export const AssetRenamePayloadSchema = Schema.Struct({
  name: AssetNameSchema,
}).annotate({ identifier: "AssetRenamePayload" });

export type AssetPermission = typeof AssetPermissionSchema.Type;

export const PostgresForeignKeyViolationSchema = Schema.Struct({
  // Postgres reports RESTRICT as 23001 and other FK violations as 23503.
  code: Schema.Literals(["23001", "23503"]),
}).annotate({ identifier: "PostgresForeignKeyViolation" });

export const SQLiteForeignKeyViolation = Schema.Struct({
  message: Schema.String.check(
    Schema.isPattern(/FOREIGN KEY constraint failed/i),
  ),
}).annotate({ identifier: "SQLiteForeignKeyViolation" });

export const AssetSchema = Schema.Struct({
  id: AssetListItemSchema.fields.id,
  organizationId: Schema.String,
  name: AssetListItemSchema.fields.name,
  mimeType: AssetListItemSchema.fields.mimeType,
  byteSize: AssetListItemSchema.fields.byteSize,
  checksum: Schema.NonEmptyString,
  metadata: Schema.Record(Schema.String, Schema.Unknown),
  createdBy: Schema.String,
  createdAt: AssetListItemSchema.fields.createdAt,
  updatedAt: AssetListItemSchema.fields.updatedAt,
}).annotate({ identifier: "Asset" });

export const S3Config = Schema.Struct({
  bucketName: Schema.NonEmptyString,
  region: Schema.NonEmptyString,
  endpoint: Schema.optional(
    Schema.URLFromString.check(
      Schema.makeFilter(
        (url) =>
          (url.protocol === "https:" || url.protocol === "http:") &&
          !url.username &&
          !url.password &&
          !url.search &&
          !url.hash,
      ),
    ),
  ),
  accessKeyId: Schema.NonEmptyString,
  secretAccessKey: Schema.NonEmptyString,
  sessionToken: Schema.optional(Schema.NonEmptyString),
}).annotate({ identifier: "AssetsS3Config" });
export type S3Config = typeof S3Config.Encoded;

export class AssetStorageError extends Schema.TaggedError<
  AssetStorageError,
  { readonly brand: unique symbol }
>()("AssetStorageError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

export const assetUploadDefaultBytes = 100 * 1024 * 1024;
// Ignore unsupported units and multiple ranges. S3 accepts one byte range.
const SingleByteRange = Schema.String.check(
  Schema.isPattern(/^bytes=(?:\d+-\d*|-\d+)$/i),
).annotate({ identifier: "AssetSingleByteRange" });

export const resolveAssetRange = (header: string | undefined, size: number) => {
  if (!Schema.is(SingleByteRange)(header)) return undefined;
  const [first, last] = header.slice(6).split("-");
  const start = first ? Number(first) : Math.max(0, size - Number(last));
  const end = first && last ? Math.min(size - 1, Number(last)) : size - 1;
  if (start > end || start >= size) return null;
  return { start, end, size };
};
// At most 954 parts, within one ListParts page.
export const assetUploadMaxBytes = 5_000_000_000;
export const assetPartBytes = 5 * 1024 * 1024;
export const assetMaxPartBytes = 16 * 1024 * 1024;
export const AssetPartSize = Schema.Int.check(
  Schema.isBetween({ minimum: assetPartBytes, maximum: assetMaxPartBytes }),
).annotate({ identifier: "AssetPartSize" });
export const AssetPartNumber = Schema.Int.check(
  Schema.isBetween({
    minimum: 1,
    maximum: Math.ceil(assetUploadMaxBytes / assetPartBytes),
  }),
).annotate({ identifier: "AssetPartNumber" });
export const AssetUploadSizeSchema = Schema.Int.check(
  Schema.isBetween({ minimum: 1, maximum: assetUploadMaxBytes }),
).annotate({ identifier: "AssetUploadSize" });
export const AssetUploadOptions = Schema.Struct({
  zipModes: Schema.optionalKey(Schema.Array(AssetZipMode)),
  maxUploadBytes: AssetUploadSizeSchema,
  partSize: Schema.optionalKey(AssetPartSize),
}).annotate({ identifier: "AssetUploadOptions" });
export const AssetUploadPayloadSchema = Schema.Struct({
  zipMode: Schema.optionalKey(AssetZipMode),
  name: Schema.NonEmptyString,
  mimeType: Schema.NonEmptyString,
  byteSize: Schema.Int,
  checksum: Schema.NonEmptyString,
  partChecksums: Schema.optionalKey(
    Schema.Array(Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/))).check(
      Schema.isMaxLength(954),
    ),
  ),
  assetId: Schema.optional(Schema.String.check(Schema.isUUID())),
}).annotate({ identifier: "AssetUploadPayload" });

// Private metadata stored with the existing actor-scoped intent.
export const AssetUploadIntent = Schema.Struct({
  ...AssetUploadPayloadSchema.fields,
  multipartUploadId: Schema.optionalKey(Schema.NonEmptyString),
  presignedParts: Schema.optionalKey(Schema.Literal(true)),
  partSize: Schema.optionalKey(AssetPartSize),
}).annotate({ identifier: "AssetUploadIntent" });

export const AssetUploadSchema = Schema.Struct({
  uploadToken: Schema.String.check(Schema.isUUID()),
  uploadUrl: Schema.String,
  contentType: Schema.NonEmptyString,
  partSize: Schema.optionalKey(AssetPartSize),
  presignedParts: AssetUploadIntent.fields.presignedParts,
}).annotate({ identifier: "AssetUpload" });

export const AssetPartUrl = Schema.Struct({
  url: Schema.NonEmptyString,
}).annotate({ identifier: "AssetPartUrl" });

export const AssetUploadTokenSchema = Schema.Struct({
  uploadToken: AssetUploadSchema.fields.uploadToken,
}).annotate({ identifier: "AssetUploadToken" });

export const AssetUploadCompletionPayloadSchema = Schema.Struct({
  ...AssetUploadPayloadSchema.fields,
  ...AssetUploadTokenSchema.fields,
}).annotate({ identifier: "AssetUploadCompletionPayload" });

export const AssetUploadScanKey = Schema.Struct({
  organizationId: Schema.String,
  createdBy: Schema.NonEmptyString,
  uploadToken: Schema.String.check(Schema.isUUID()),
}).annotate({ identifier: "AssetUploadScanKey" });

export const AssetUploadScanStatus = Schema.Struct({
  uploadToken: AssetUploadScanKey.fields.uploadToken,
  status: Schema.Literals([
    "pending",
    "published",
    "rejected",
    "unscannable",
    "invalid",
    "failed",
  ]),
  assetId: Schema.NullOr(Schema.String.check(Schema.isUUID())),
}).annotate({ identifier: "AssetUploadScanStatus" });

export const AssetUploadPhase = Schema.Literals([
  "verifying",
  "scanning-malware",
]).annotate({ identifier: "AssetUploadPhase" });

export const AssetUploadProgressSchema = Schema.Struct({
  ...AssetUploadScanStatus.fields,
  phase: Schema.optionalKey(AssetUploadPhase),
}).annotate({ identifier: "AssetUploadProgress" });

export const AssetUploadAttemptQuery = Schema.Struct({
  attemptId: Schema.optionalKey(
    AssetUploadSchema.fields.uploadToken.annotate({
      description: "Required for a replacement; omit it for a new asset.",
    }),
  ),
}).annotate({ identifier: "AssetUploadAttemptQuery" });

export const AssetUploadTargetSchema = Schema.Struct({
  assetId: AssetUploadSchema.fields.uploadToken,
  ...AssetUploadAttemptQuery.fields,
}).annotate({ identifier: "AssetUploadTarget" });

export const AssetUploadStartSchema = Schema.Struct({
  ...AssetUploadTargetSchema.fields,
  uploadUrl: AssetUploadSchema.fields.uploadUrl,
  contentType: AssetUploadSchema.fields.contentType,
  partSize: AssetUploadSchema.fields.partSize,
  presignedParts: AssetUploadSchema.fields.presignedParts,
}).annotate({ identifier: "AssetUploadStart" });

export const AssetUploadStateSchema = AssetUploadTargetSchema.mapFields(
  (fields) => ({
    ...fields,
    uploadStatus: AssetUploadScanStatus.fields.status,
    phase: Schema.optionalKey(AssetUploadPhase),
  }),
).annotate({ identifier: "AssetUploadState" });

export const AssetUploadPublication = Schema.Struct({
  executionId: Schema.NonEmptyString,
  assetId: Schema.String.check(Schema.isUUID()),
}).annotate({ identifier: "AssetUploadPublication" });

export const AssetUploadPublicationRequest = Schema.Struct({
  organizationId: AssetUploadScanKey.fields.organizationId,
  uploadToken: AssetUploadScanKey.fields.uploadToken,
}).annotate({ identifier: "AssetUploadPublicationRequest" });

export const AssetUploadFinalization = Schema.Struct({
  payload: AssetUploadPayloadSchema,
  assetId: Schema.String.check(Schema.isUUID()),
  previousObjectKey: Schema.optional(Schema.String),
}).annotate({ identifier: "AssetUploadFinalization" });

export const AssetParamsSchema = Schema.Struct({
  assetId: Schema.String.check(Schema.isUUID()),
}).annotate({ identifier: "AssetParams" });

export const AssetIdsPayloadSchema = Schema.Struct({
  ids: Schema.Array(Schema.String.check(Schema.isUUID())).check(
    Schema.isMinLength(1),
  ),
}).annotate({ identifier: "AssetIdsPayload" });

export type AssetIdsPayload = typeof AssetIdsPayloadSchema.Type;
export type Asset = typeof AssetSchema.Type;

export const AssetDeleteResultSchema = Schema.Struct({
  deletedIds: Schema.Array(Schema.String.check(Schema.isUUID())),
  failures: Schema.Array(
    Schema.Struct({
      id: Schema.String.check(Schema.isUUID()),
      reason: Schema.Union([
        Schema.Literal("not_found"),
        Schema.Literal("in_use"),
      ]),
    }),
  ),
}).annotate({ identifier: "AssetDeleteResult" });

export const AssetDownloadSchema = Schema.Struct({
  url: Schema.String,
}).annotate({ identifier: "AssetDownload" });

export const AssetTextSchema = Schema.Struct({
  id: Schema.String.check(Schema.isUUID()),
  name: Schema.NonEmptyString,
  mimeType: Schema.NonEmptyString,
  byteSize: Schema.Int,
  content: Schema.String,
}).annotate({ identifier: "AssetText" });

export const AssetExtractedTextSchema = Schema.Struct({
  content: Schema.String,
  contentByteSize: Schema.Int,
  truncated: Schema.Boolean,
}).annotate({ identifier: "AssetExtractedText" });

const NonNegativeInt = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

export const AssetExtractedChunkSchema = Schema.Struct({
  ordinal: NonNegativeInt,
  content: Schema.NonEmptyString.check(Schema.isMaxLength(16384)),
  headingPath: Schema.String.check(Schema.isMaxLength(1000)),
  byteStart: NonNegativeInt,
  byteEnd: NonNegativeInt,
  firstPage: Schema.NullOr(Schema.Int),
  lastPage: Schema.NullOr(Schema.Int),
})
  .check(
    Schema.makeFilter(
      ({ byteStart, byteEnd }) =>
        byteEnd >= byteStart ||
        "The end offset must not precede the start offset",
    ),
  )
  .annotate({ identifier: "AssetExtractedChunk" });

export const AssetIndexedTextSchema = Schema.Struct({
  ...AssetExtractedTextSchema.fields,
  chunks: Schema.Array(AssetExtractedChunkSchema).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(100000),
  ),
}).annotate({ identifier: "AssetIndexedText" });

export const AssetChunkSchema = Schema.Struct({
  ...AssetExtractedChunkSchema.fields,
  id: Schema.String.check(Schema.isUUID()),
  processingId: Schema.String.check(Schema.isUUID()),
}).annotate({ identifier: "AssetChunk" });

export const AssetOutlineEntrySchema = Schema.Struct({
  headingPath: Schema.String,
  firstOrdinal: NonNegativeInt,
  lastOrdinal: NonNegativeInt,
}).annotate({ identifier: "AssetOutlineEntry" });

export const AssetOverviewSchema = Schema.Struct({
  id: Schema.String.check(Schema.isUUID()),
  name: Schema.String,
  mimeType: Schema.String,
  processingId: Schema.NullOr(Schema.String.check(Schema.isUUID())),
  status: Schema.Literals([
    "pending",
    "running",
    "completed",
    "failed",
    "unsupported",
    "disabled",
  ]),
  totalBytes: NonNegativeInt,
  totalChunks: NonNegativeInt,
  failure: Schema.NullOr(Schema.String),
}).annotate({ identifier: "AssetOverview" });

export const AssetOverviewResponseSchema = Schema.Struct({
  ...AssetOverviewSchema.fields,
  outline: Schema.Array(AssetOutlineEntrySchema),
  nextOutlineOffset: Schema.NullOr(NonNegativeInt),
}).annotate({ identifier: "AssetOverviewResponse" });

export const AssetOverviewRequestSchema = Schema.Struct({
  organizationId: Schema.String,
  assetId: Schema.String.check(Schema.isUUID()),
  outlineOffset: Schema.optional(
    NonNegativeInt.check(Schema.isLessThanOrEqualTo(100000)),
  ),
}).annotate({ identifier: "AssetOverviewRequest" });

export const AssetSearchRequestSchema = Schema.Struct({
  assetId: Schema.String.check(Schema.isUUID()),
  processingId: Schema.String.check(Schema.isUUID()),
  query: Schema.NonEmptyString.check(Schema.isMaxLength(500)),
  language: Schema.Literals(["en", "fr"]),
  offset: Schema.optional(
    NonNegativeInt.check(Schema.isLessThanOrEqualTo(100000)),
  ),
  headingPath: Schema.optional(Schema.String.check(Schema.isMaxLength(1000))),
}).annotate({ identifier: "AssetSearchRequest" });

export const AssetScopedSearchRequestSchema = Schema.Struct({
  ...AssetSearchRequestSchema.fields,
  processingId: Schema.optional(AssetSearchRequestSchema.fields.processingId),
  organizationId: Schema.String,
}).annotate({ identifier: "AssetScopedSearchRequest" });

export const AssetSearchHitSchema = Schema.Struct({
  id: AssetChunkSchema.fields.id,
  processingId: AssetChunkSchema.fields.processingId,
  ordinal: AssetChunkSchema.fields.ordinal,
  headingPath: AssetChunkSchema.fields.headingPath,
  byteStart: AssetChunkSchema.fields.byteStart,
  byteEnd: AssetChunkSchema.fields.byteEnd,
  firstPage: AssetChunkSchema.fields.firstPage,
  lastPage: AssetChunkSchema.fields.lastPage,
  snippet: Schema.String,
  score: Schema.Finite,
}).annotate({ identifier: "AssetSearchHit" });

export const AssetSearchResponseSchema = Schema.Struct({
  assetId: Schema.String.check(Schema.isUUID()),
  processingId: Schema.String.check(Schema.isUUID()),
  hits: Schema.Array(AssetSearchHitSchema),
  nextOffset: Schema.NullOr(NonNegativeInt),
}).annotate({ identifier: "AssetSearchResponse" });

export const AssetReadChunksRequestSchema = Schema.Struct({
  assetId: Schema.String.check(Schema.isUUID()),
  processingId: Schema.String.check(Schema.isUUID()),
  ordinals: Schema.Array(
    NonNegativeInt.check(Schema.isLessThanOrEqualTo(100000)),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(4)),
  includeNeighbors: Schema.optional(Schema.Boolean),
}).annotate({ identifier: "AssetReadChunksRequest" });

export const AssetScopedReadChunksRequestSchema = Schema.Struct({
  ...AssetReadChunksRequestSchema.fields,
  organizationId: Schema.String,
}).annotate({ identifier: "AssetScopedReadChunksRequest" });

export const AssetReadChunksResponseSchema = Schema.Struct({
  assetId: Schema.String.check(Schema.isUUID()),
  processingId: Schema.String.check(Schema.isUUID()),
  chunks: Schema.Array(AssetChunkSchema),
}).annotate({ identifier: "AssetReadChunksResponse" });

export const AssetChunkIdsSchema = Schema.Array(
  AssetChunkSchema.fields.id,
).check(Schema.isMinLength(1), Schema.isMaxLength(4));

export const AssetScopedReadChunkIdsSchema = Schema.Struct({
  assetId: AssetReadChunksRequestSchema.fields.assetId,
  organizationId: Schema.String,
  ids: AssetChunkIdsSchema,
  includeNeighbors: AssetReadChunksRequestSchema.fields.includeNeighbors,
}).annotate({ identifier: "AssetScopedReadChunkIds" });

export const AssetDetailsSchema = AssetOverviewResponseSchema.mapFields(
  (fields) => ({
    ...Struct.omit(fields, ["processingId"]),
    url: Schema.String,
  }),
).annotate({ identifier: "AssetDetails" });

const AssetChunkMatchesSchema = AssetSearchResponseSchema.mapFields(
  (fields) => ({
    ...Struct.omit(fields, ["processingId"]),
    hits: Schema.Array(
      AssetSearchHitSchema.mapFields((hit) =>
        Struct.omit(hit, ["processingId"]),
      ).annotate({ identifier: "AssetChunkMatch" }),
    ),
  }),
).annotate({ identifier: "AssetChunkMatches" });

const AssetChunkContentsSchema = AssetReadChunksResponseSchema.mapFields(
  (fields) => ({
    ...Struct.omit(fields, ["processingId"]),
    chunks: Schema.Array(
      AssetChunkSchema.mapFields((chunk) =>
        Struct.omit(chunk, ["processingId"]),
      ).annotate({ identifier: "AssetChunkContent" }),
    ),
  }),
).annotate({ identifier: "AssetChunkContents" });

export const AssetChunksResponseSchema = Schema.Union([
  AssetChunkMatchesSchema,
  AssetChunkContentsSchema,
]).annotate({ identifier: "AssetChunksResponse" });

export const AssetChunksQuerySchema = Schema.Struct({
  query: Schema.optionalKey(
    AssetSearchRequestSchema.fields.query.annotate({
      description:
        "Terms to search in the current document index. Use either query or ids.",
    }),
  ),
  language: Schema.optionalKey(
    AssetSearchRequestSchema.fields.language.annotate({
      description: "Document language for keyword search; defaults to en.",
    }),
  ),
  offset: Schema.optionalKey(
    NonNegativeInt.check(Schema.isLessThanOrEqualTo(100000)).annotate({
      description: "Continuation offset from a previous search response.",
    }),
  ),
  headingPath: AssetSearchRequestSchema.fields.headingPath,
  ids: Schema.optionalKey(
    AssetChunkIdsSchema.annotate({
      description:
        "One to four chunk IDs returned by search. Repeat ids for multiple chunks.",
    }),
  ),
  includeNeighbors: AssetReadChunksRequestSchema.fields.includeNeighbors,
}).annotate({ identifier: "AssetChunksQuery" });

export class AssetTextChunkInvalid extends Schema.TaggedError<
  AssetTextChunkInvalid,
  { readonly brand: unique symbol }
>()(
  "AssetTextChunkInvalid",
  { message: Schema.String },
  { httpApiStatus: 400 },
) {}

export class AssetTextVersionChanged extends Schema.TaggedError<
  AssetTextVersionChanged,
  { readonly brand: unique symbol }
>()(
  "AssetTextVersionChanged",
  { assetId: Schema.String },
  { httpApiStatus: 409 },
) {}

export class AssetExtractionFailed extends Schema.TaggedError<
  AssetExtractionFailed,
  { readonly brand: unique symbol }
>()("AssetExtractionFailed", { message: Schema.String }) {}

export class AssetNotFound extends Schema.TaggedError<
  AssetNotFound,
  { readonly brand: unique symbol }
>()("AssetNotFound", { assetId: Schema.String }, { httpApiStatus: 404 }) {}

export class AssetUploadInvalid extends Schema.TaggedError<
  AssetUploadInvalid,
  { readonly brand: unique symbol }
>()("AssetUploadInvalid", { message: Schema.String }, { httpApiStatus: 400 }) {}

export class AssetInUse extends Schema.TaggedError<
  AssetInUse,
  { readonly brand: unique symbol }
>()("AssetInUse", { assetId: Schema.String }, { httpApiStatus: 409 }) {}

export type AssetUploadPayload = typeof AssetUploadPayloadSchema.Type;
export type AssetUploadCompletionPayload =
  typeof AssetUploadCompletionPayloadSchema.Type;

export const AssetRowSchema = Schema.Struct({
  ...AssetSchema.fields,
  byteSize: Schema.Union([
    Schema.Int,
    Schema.FiniteFromString,
    Schema.BigInt.pipe(
      Schema.decodeTo(Schema.Int, {
        decode: SchemaGetter.transform(Number),
        encode: SchemaGetter.transform(BigInt),
      }),
    ),
  ]).check(Schema.isInt()),
  objectKey: Schema.String,
}).annotate({ identifier: "AssetRow" });

export const AssetOrganizationRequestSchema = Schema.Struct({
  organizationId: Schema.String,
}).annotate({ identifier: "AssetOrganizationRequest" });

export const AssetListRequestSchema = Schema.Struct({
  ...AssetOrganizationRequestSchema.fields,
  ...AssetListQuerySchema.fields,
}).annotate({ identifier: "AssetListRequest" });

export const AssetRequestSchema = Schema.Struct({
  ...AssetOrganizationRequestSchema.fields,
  ...AssetParamsSchema.fields,
}).annotate({ identifier: "AssetRequest" });

export const AssetRenameRequestSchema = Schema.Struct({
  ...AssetRequestSchema.fields,
  ...AssetRenamePayloadSchema.fields,
}).annotate({ identifier: "AssetRenameRequest" });

export const AssetProcessingSchema = Schema.Struct({
  id: Schema.String.check(Schema.isUUID()),
  assetId: Schema.String.check(Schema.isUUID()),
  checksum: Schema.String,
  mimeType: Schema.String,
  processorVersion: Schema.Int,
  status: Schema.Literals(["pending", "running", "completed", "failed"]),
  content: Schema.NullOr(Schema.String),
  contentByteSize: Schema.NullOr(Schema.Int),
  truncated: Schema.NullOr(Schema.Boolean),
  failure: Schema.NullOr(Schema.String),
  startedAt: Schema.NullOr(Schema.Date),
  completedAt: Schema.NullOr(Schema.Date),
  createdAt: Schema.Date,
}).annotate({ identifier: "AssetProcessing" });

export const AssetProcessingIdSchema = Schema.Struct({
  processingId: Schema.String.check(Schema.isUUID()),
}).annotate({ identifier: "AssetProcessingId" });

export const TextAssetRow = Schema.Struct({
  ...AssetRowSchema.fields,
  createdAt: Schema.DateFromString,
  updatedAt: Schema.DateFromString,
  metadata: Schema.fromJsonString(AssetSchema.fields.metadata),
}).annotate({ identifier: "TextAssetRow" });

export const TextAssetProcessing = Schema.Struct({
  ...AssetProcessingSchema.fields,
  createdAt: Schema.DateFromString,
  startedAt: Schema.NullOr(Schema.DateFromString),
  completedAt: Schema.NullOr(Schema.DateFromString),
  truncated: Schema.NullOr(Schema.BooleanFromBit),
}).annotate({ identifier: "TextAssetProcessing" });

export const MysqlForeignKeyViolation = Schema.Struct({
  code: Schema.Literal("ER_ROW_IS_REFERENCED_2"),
}).annotate({ identifier: "MysqlForeignKeyViolation" });
