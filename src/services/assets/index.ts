import { Digest, SecureRandom } from "effect/crypto";
import { makeS3Storage } from "./s3.js";
import { verifiedMultipart } from "./multipart.js";
import { scanZipFolder, unpackZip, zipByteLimit } from "./zip.js";
import { Credentials as S3Credentials } from "@distilled.cloud/s3/Credentials";
import { Endpoint as S3Endpoint } from "@distilled.cloud/s3/Endpoint";
import { FetchHttpClient } from "effect/http";
import {
  Array,
  Context,
  Effect,
  Exit,
  Layer,
  Option,
  Redacted,
  Schema,
  Semaphore,
  Stream,
} from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import {
  boundFileBytes,
  collectFileBytes,
} from "../../lib/file-content/index.js";
import { AssetsAccess, type AssetsAuthorization } from "./access.js";
import { AssetScanner, combineAssetScanners } from "./scanning/index.js";

export {
  AssetsAccess,
  type AssetsAuthorization,
  type AssetsPermissionMatrix,
} from "./access.js";

import {
  AssetInUse,
  AssetStorageError,
  S3Config,
  AssetExtractionFailed,
  AssetNotFound,
  AssetUploadInvalid,
  AssetUploadFinalization,
  AssetUploadCompletionPayloadSchema,
  AssetUploadPayloadSchema,
  AssetUploadPhase,
  AssetUploadProgressSchema,
  AssetUploadSizeSchema,
  assetUploadDefaultBytes,
  assetPartBytes,
  AssetPartSize,
  AssetPartNumber,
  AssetUploadIntent,
  AssetUploadOptions,
  resolveAssetRange,
  AssetUploadPublication,
  AssetUploadPublicationRequest,
  AssetUploadScanKey,
  AssetUploadScanStatus,
  type AssetUploadCompletionPayload,
  type AssetUploadPayload,
  AssetRowSchema,
  TextAssetRow,
  TextAssetProcessing,
  MysqlForeignKeyViolation,
  AssetRequestSchema,
  AssetProcessingSchema,
  AssetProcessingIdSchema,
  PostgresForeignKeyViolationSchema,
  SQLiteForeignKeyViolation,
  AssetIndexedTextSchema,
} from "./api.schema.js";
import {
  AssetProcessing,
  AssetProcessingLimitsSchema,
  type AssetProcessor,
} from "./processing/index.js";
import { FinalizeAssetUploadV1, ProcessAssetDocumentV2 } from "./workflow.js";
import { makeRetrieval } from "./retrieval.js";
import { limitTextBytes } from "./text.js";
import { migrateAssetsWith } from "./migrations/index.js";
import { makeAssetsApiLayer, makeAssetsHandlers } from "./api.builder.js";
import { makeAssetCatalog, packageKey } from "./catalog.js";
import { AssetZipPath, isAssetUploadAllowed, type ZipMode } from "./schema.js";
export type { ZipMode } from "./schema.js";
import { assetSql, type AssetSqlOptions } from "./sql.js";
export { UnsupportedAssetDialect } from "./sql.js";
export { AssetProcessing, type AssetProcessor } from "./processing/index.js";
export {
  AssetScanner,
  AssetScanError,
  AssetScanVerdict,
} from "./scanning/index.js";

export interface AssetStorageOptions extends AssetSqlOptions {
  /** Send browser PUTs to S3 (default) or through the authenticated Assets API. */
  readonly mode?: "presigned" | "direct";
  /** Defaults to 100 MiB. Multipart supports 5 GB with streaming scanners. */
  readonly maxUploadBytes?: number;
  /** Multipart upload part size, 5–16 MiB. */
  readonly partSize?: number;
  /** S3 bucket override; defaults to S3_BUCKET. */
  readonly bucket?: string;
  /** Optional FileInput-style restriction on the built-in upload types. */
  readonly uploadAccept?: string;
  /** Restrict ZIP uploads. Packages require a scanner. */
  readonly zipModes?: readonly ZipMode[];
}

export type AssetsOptions<
  ScanError = never,
  ScanServices = never,
  ProcessError = never,
  ProcessServices = never,
> = AssetStorageOptions & {
  readonly scanners?: ReadonlyArray<
    Layer.Layer<AssetScanner, ScanError, ScanServices>
  >;
  /** Omit or pass false to disable indexing. */
  readonly processor?:
    Layer.Layer<AssetProcessing, ProcessError, ProcessServices> | false;
};

const stagingKey = ({
  organizationId,
  uploadToken,
}: Pick<typeof AssetUploadScanKey.Type, "organizationId" | "uploadToken">) =>
  `scan-staging/organizations/${organizationId}/${uploadToken}`;
const scannedKey = (organizationId: string, executionId: string) =>
  `organizations/${organizationId}/scanned/${executionId}`;
const expandsZip = (payload: AssetUploadPayload) =>
  payload.zipMode === "package";
const validateUpload = (
  payload: AssetUploadPayload,
  {
    uploadAccept,
    zipModes,
    maxUploadBytes = assetUploadDefaultBytes,
  }: AssetStorageOptions,
) => {
  if (
    (payload.zipMode && payload.mimeType !== "application/zip") ||
    (payload.mimeType === "application/zip" &&
      zipModes &&
      !zipModes.includes(payload.zipMode ?? "preserve")) ||
    (expandsZip(payload) && payload.byteSize > zipByteLimit)
  )
    return Effect.fail(
      new AssetUploadInvalid({
        message: "Invalid ZIP import mode, size or replacement",
      }),
    );
  if (
    !Schema.is(AssetUploadSizeSchema)(payload.byteSize) ||
    payload.byteSize > maxUploadBytes ||
    (payload.byteSize > assetUploadDefaultBytes && !payload.partChecksums)
  ) {
    return Effect.fail(
      new AssetUploadInvalid({
        message: `File size must be between 1 and ${maxUploadBytes} bytes`,
      }),
    );
  }
  if (!isAssetUploadAllowed(payload, uploadAccept)) {
    return Effect.fail(
      new AssetUploadInvalid({ message: "Unsupported file type" }),
    );
  }
  if (!/^[a-f\d]{64}$/i.test(payload.checksum)) {
    return Effect.fail(
      new AssetUploadInvalid({
        message: "Checksum must be a SHA-256 hex digest",
      }),
    );
  }
  return Effect.void;
};

const sha256 = (bytes: Uint8Array) =>
  Digest.Digest.use((digest) => digest.digestHex(Digest.sha256, bytes)).pipe(
    Effect.provide(Digest.layerWebCrypto),
  );

export { AssetStorageError, S3Config, S3Credentials, S3Endpoint };
const readExactBytes = <E>(
  source: Stream.Stream<Uint8Array, E>,
  size: number,
) =>
  Effect.gen(function* () {
    const bytes = new Uint8Array(size);
    let offset = 0;
    yield* Stream.runForEachWhile(source, (chunk) =>
      Effect.sync(() => {
        const start = offset;
        offset += chunk.byteLength;
        if (offset > size) return false;
        bytes.set(chunk, start);
        return true;
      }),
    );
    return offset === size ? bytes : null;
  });

const make = (
  options: Omit<AssetStorageOptions, "bucket">,
  storage: Effect.Success<ReturnType<typeof makeS3Storage>>,
  processor: AssetProcessor | undefined,
  scanner?: AssetScanner["Service"],
) =>
  Effect.gen(function* () {
    const random = yield* SecureRandom.SecureRandom.pipe(
      Effect.provide(SecureRandom.layerWebCrypto),
    );
    const limits = processor
      ? yield* Schema.decodeEffect(AssetProcessingLimitsSchema)(
          processor.limits,
        )
      : undefined;
    const sql = yield* SqlClient.SqlClient;
    const dialect = yield* assetSql(sql, options);
    const {
      batchOnly,
      batch,
      expiryClock: databaseNow,
      rowFormat,
      returning,
    } = dialect;
    const assetRow = rowFormat === "native" ? AssetRowSchema : TextAssetRow;
    const processingRow =
      rowFormat === "native" ? AssetProcessingSchema : TextAssetProcessing;
    const now = () =>
      rowFormat === "native" ? new Date() : new Date().toISOString();
    const readObject = (key: string) => storage.read(key);
    const direct = options.mode === "direct";
    const partSize = options.partSize ?? assetPartBytes;
    const uploadOptions: typeof AssetUploadOptions.Type = {
      zipModes: (options.zipModes ?? (["preserve", "package"] as const)).filter(
        (mode) => mode === "preserve" || scanner !== undefined,
      ),
      maxUploadBytes: options.maxUploadBytes ?? assetUploadDefaultBytes,
      ...(direct ||
      options.partSize ||
      (options.maxUploadBytes ?? 0) > assetUploadDefaultBytes
        ? { partSize }
        : {}),
    };
    const multipartKey = (key: typeof AssetUploadScanKey.Type) =>
      `organizations/${key.organizationId}/multipart/${key.uploadToken}`;
    const semaphore = yield* Semaphore.make(limits?.concurrency ?? 1);

    const { list, query, stats, rename, readAsset, lockAsset } =
      makeAssetCatalog(sql, dialect);
    const readProcessing = SqlSchema.findOneOption({
      Request: AssetProcessingIdSchema,
      Result: processingRow,
      execute: ({ processingId }) =>
        sql`SELECT * FROM asset_processings WHERE id = ${processingId}`,
    });

    const failProcessing = Effect.fn("Assets.failProcessing")(function* (
      processingId: string,
      failure: string,
    ) {
      yield* sql`UPDATE asset_processings SET status = 'failed', failure = ${failure}, completed_at = ${now()} WHERE id = ${processingId} AND status IN ('pending', 'running')`;
    });

    const startProcessing = Effect.fn("Assets.startProcessing")(function* (
      asset: typeof AssetRowSchema.Type,
    ) {
      if (!limits || !processor?.supports(asset.mimeType)) return;
      const candidateId = yield* random.uuidV7();
      const processing = yield* SqlSchema.findOne({
        Request: AssetRowSchema,
        Result: processingRow,
        execute: (asset) => {
          const insert = sql`
          INSERT INTO asset_processings (id, asset_id, checksum, mime_type, processor_version)
           VALUES (${candidateId}, ${asset.id}, ${asset.checksum}, ${asset.mimeType}, ${limits.processorVersion})
          `;
          if (dialect.name === "mysql")
            return sql.withTransaction(
              sql`${insert} ON DUPLICATE KEY UPDATE status = status`.pipe(
                Effect.andThen(sql`SELECT * FROM asset_processings WHERE asset_id = ${asset.id} AND checksum = ${asset.checksum}
              AND mime_type = ${asset.mimeType} AND processor_version = ${limits.processorVersion}`),
              ),
            );
          return sql`${insert}
          ON CONFLICT (asset_id, checksum, mime_type, processor_version)
          DO UPDATE SET status = asset_processings.status RETURNING *
        `;
        },
      })(asset);
      if (processing.status !== "pending") return;

      yield* ProcessAssetDocumentV2.execute(
        { processingId: processing.id },
        { discard: true },
      ).pipe(
        Effect.catchCause((cause) =>
          failProcessing(processing.id, String(cause)).pipe(
            Effect.andThen(
              Effect.logError("Failed to enqueue asset processing", {
                assetId: asset.id,
                processingId: processing.id,
              }),
            ),
          ),
        ),
      );
    });

    const prepareUpload = Effect.fn("Assets.prepareUpload")(function* ({
      organizationId,
      payload,
      stage,
    }: {
      organizationId: string;
      payload: AssetUploadPayload;
      stage: boolean;
    }) {
      yield* validateUpload(payload, options);
      if (expandsZip(payload) && (!scanner || !stage))
        return yield* new AssetUploadInvalid({
          message: "ZIP imports require staged scanning",
        });
      if (payload.partChecksums && payload.byteSize <= partSize)
        return yield* new AssetUploadInvalid({
          message: "Unexpected multipart checksums",
        });
      if (payload.assetId) {
        const asset = yield* readAsset({
          organizationId,
          assetId: payload.assetId,
        });
        if (Option.isNone(asset))
          return yield* new AssetNotFound({ assetId: payload.assetId });
      }

      const uploadToken = yield* random.uuidV4();
      if (direct || payload.partChecksums) {
        const path = `/api/assets/${payload.assetId ?? uploadToken}/upload${direct ? "" : "/part"}`;
        const multipart = payload.byteSize > partSize;
        if (
          multipart &&
          (!payload.partChecksums ||
            payload.partChecksums.length !==
              Math.ceil(payload.byteSize / partSize) ||
            (yield* sha256(
              new TextEncoder().encode(payload.partChecksums.join("")),
            )) !== payload.checksum)
        )
          return yield* new AssetUploadInvalid({
            message: "Invalid multipart checksum manifest",
          });
        return {
          ...(!direct ? { presignedParts: true as const } : {}),
          ...(multipart ? { partSize } : {}),
          uploadToken,
          uploadUrl: payload.assetId
            ? `${path}?attemptId=${uploadToken}`
            : path,
          contentType: payload.mimeType,
        };
      }
      const objectKey = stage
        ? stagingKey({ organizationId, uploadToken })
        : `organizations/${organizationId}/uploads/${uploadToken}`;
      return {
        uploadToken,
        uploadUrl: yield* storage.uploadUrl(
          objectKey,
          payload.mimeType,
          payload.byteSize,
        ),
        contentType: payload.mimeType,
      };
    });

    const createUpload = (input: {
      organizationId: string;
      payload: AssetUploadPayload;
    }) =>
      direct || input.payload.partChecksums || expandsZip(input.payload)
        ? Effect.fail(
            new AssetUploadInvalid({
              message:
                "Direct and multipart uploads require beginUpload with an actor",
            }),
          )
        : prepareUpload({ ...input, stage: Boolean(scanner) });

    // The host can schedule a bounded sweep even when no new uploads arrive.
    // Keep the intent until storage cleanup succeeds so failures are replayable.
    const sweepExpiredUploads = Effect.fn("Assets.cleanupExpiredUploads")(
      function* (organizationId: string, limit: 1 | 16) {
        const expired = SqlSchema.findAll({
          Request: Schema.Void,
          Result: Schema.Struct({
            uploadToken: AssetUploadScanKey.fields.uploadToken,
            createdBy: AssetUploadScanKey.fields.createdBy,
            payload: dialect.json(AssetUploadIntent),
          }).annotate({ identifier: "ExpiredAssetUpload" }),
          execute:
            () => sql`SELECT upload_token, actor_id AS created_by, payload FROM asset_upload_intents
          WHERE organization_id=${organizationId} AND expires_at <= ${databaseNow}
          ORDER BY expires_at, upload_token LIMIT ${limit} ${dialect.lock === "writer" ? sql`` : sql`FOR UPDATE`}`,
        })();
        // Wait for any publisher holding the intent lock, then release before S3 I/O.
        const rows = yield* dialect.lock === "writer"
          ? expired
          : sql.withTransaction(expired);
        for (const { uploadToken, createdBy, payload } of rows) {
          const key = { organizationId, createdBy, uploadToken };
          if (payload.multipartUploadId) {
            if (
              expandsZip(payload) ||
              Option.isNone(yield* readUploadPublication(key))
            ) {
              const objectKey = multipartKey(key);
              yield* storage.abort(objectKey, payload.multipartUploadId);
              yield* storage.remove(objectKey);
            }
          } else {
            yield* storage.remove(stagingKey(key));
          }
          yield* sql`DELETE FROM asset_upload_intents WHERE organization_id=${organizationId}
          AND upload_token=${uploadToken} AND actor_id=${createdBy} AND expires_at <= ${databaseNow}`;
        }
        return rows.length;
      },
    );
    const cleanupExpiredUploads = ({
      organizationId,
    }: {
      organizationId: string;
    }) => sweepExpiredUploads(organizationId, 16);

    const beginUpload = Effect.fn("Assets.beginUpload")(function* ({
      organizationId,
      createdBy,
      payload,
    }: {
      organizationId: string;
      createdBy: string;
      payload: AssetUploadPayload;
    }) {
      payload = yield* Schema.decodeEffect(AssetUploadPayloadSchema)(payload);
      const upload = yield* prepareUpload({
        organizationId,
        payload,
        stage: true,
      });
      // Bound maintenance on the upload path. Idle tenants use the scheduled sweep.
      yield* sweepExpiredUploads(organizationId, 1).pipe(
        Effect.timeout("2 seconds"),
        Effect.catch(() => Effect.logWarning("Expired asset cleanup deferred")),
      );
      const key = multipartKey({
        organizationId,
        createdBy,
        uploadToken: upload.uploadToken,
      });
      const multipartUploadId = upload.partSize
        ? yield* storage.start(key, payload.mimeType)
        : undefined;
      const json = yield* Schema.encodeEffect(
        Schema.fromJsonString(AssetUploadIntent),
      )({
        ...payload,
        ...(upload.presignedParts ? { presignedParts: true } : {}),
        ...(multipartUploadId ? { multipartUploadId, partSize } : {}),
      });
      yield* sql`INSERT INTO asset_upload_intents (upload_token, organization_id, actor_id, payload, malware_required)
          VALUES (${upload.uploadToken}, ${organizationId}, ${createdBy}, ${rowFormat === "native" ? sql`${json}::jsonb` : sql`${json}`},
            ${rowFormat === "native" ? Boolean(scanner) : Number(Boolean(scanner))})`.pipe(
        Effect.onError(() =>
          multipartUploadId
            ? storage.abort(key, multipartUploadId).pipe(Effect.ignore)
            : Effect.void,
        ),
      );
      return upload;
    });

    const getUploadIntent = Effect.fn("Assets.getUploadIntent")(function* ({
      organizationId,
      createdBy,
      uploadToken,
    }: typeof AssetUploadScanKey.Type) {
      const rows = yield* sql<{
        payload: unknown;
      }>`SELECT payload FROM asset_upload_intents
        WHERE organization_id = ${organizationId}
          AND actor_id = ${createdBy}
          AND upload_token = ${uploadToken}
          AND expires_at > ${databaseNow}`;
      if (!rows[0])
        return yield* new AssetUploadInvalid({
          message: "Upload was not found or has expired",
        });
      return yield* Schema.decodeUnknownEffect(dialect.json(AssetUploadIntent))(
        rows[0].payload,
      );
    });

    const completeUpload = Effect.fn("Assets.completeUpload")(function* ({
      organizationId,
      createdBy,
      payload,
    }: {
      organizationId: string;
      createdBy: string;
      payload: AssetUploadCompletionPayload;
    }) {
      if (scanner || direct || payload.partChecksums || expandsZip(payload))
        return yield* new AssetUploadInvalid({
          message: "This project requires staged upload finalization",
        });
      yield* validateUpload(payload, options);
      yield* Schema.decodeEffect(AssetUploadCompletionPayloadSchema)(payload);
      const objectKey = `organizations/${organizationId}/uploads/${payload.uploadToken}`;
      // A retry can name an object already published by another completion.
      // Only remove a direct upload after a committed replacement or deletion.
      const bytes = yield* readExactBytes(
        yield* readObject(objectKey),
        payload.byteSize,
      );
      if (!bytes) {
        return yield* new AssetUploadInvalid({
          message: `Uploaded file size mismatch: expected ${payload.byteSize} bytes`,
        });
      }
      const checksum = yield* sha256(bytes);
      if (checksum !== payload.checksum.toLowerCase()) {
        return yield* new AssetUploadInvalid({
          message: `Uploaded file checksum mismatch: expected ${payload.checksum.toLowerCase()}, stored ${checksum}`,
        });
      }

      const values = {
        objectKey,
        name: payload.name,
        mimeType: payload.mimeType,
        byteSize: payload.byteSize,
        checksum: payload.checksum.toLowerCase(),
        updatedAt: now(),
      };
      const replacementAssetId = payload.assetId;
      const save = Effect.gen(function* () {
        const previous = replacementAssetId
          ? Option.getOrUndefined(
              yield* lockAsset({
                organizationId,
                assetId: replacementAssetId,
              }),
            )
          : undefined;
        if (replacementAssetId && !previous) return undefined;
        const id = replacementAssetId ?? (yield* random.uuidV4());
        const completed = yield* SqlSchema.findOneOption({
          Request: Schema.Void,
          Result: assetRow,
          execute: () => {
            const statement = previous
              ? sql`UPDATE assets SET ${sql.update(values)} WHERE organization_id = ${organizationId} AND id = ${id}
              AND object_key = ${previous.objectKey}`
              : sql`INSERT INTO assets ${sql.insert({ ...values, id, organizationId, createdBy })}`;
            return !returning
              ? statement.pipe(
                  Effect.andThen(
                    sql`SELECT * FROM assets WHERE id = ${id} AND organization_id = ${organizationId} AND object_key = ${objectKey}`,
                  ),
                )
              : sql`${statement} RETURNING *`;
          },
        })();
        return Option.isSome(completed)
          ? {
              completed: completed.value,
              previousObjectKey: previous?.objectKey,
            }
          : undefined;
      });
      const completion = yield* !returning || (replacementAssetId && !batchOnly)
        ? sql.withTransaction(save)
        : save;
      if (!completion) {
        return payload.assetId
          ? yield* new AssetNotFound({ assetId: payload.assetId })
          : yield* Effect.die("Asset completion returned no row");
      }
      if (
        completion.previousObjectKey &&
        completion.previousObjectKey !== objectKey
      ) {
        yield* storage.remove(completion.previousObjectKey).pipe(Effect.ignore);
      }
      yield* startProcessing(completion.completed);
      return completion.completed;
    });

    type ScanKey = typeof AssetUploadScanKey.Type;
    type Finalization = typeof AssetUploadFinalization.Type;
    const uploadStatus = (
      uploadToken: string,
      status: typeof AssetUploadScanStatus.Type.status,
      assetId: string | null = null,
    ): typeof AssetUploadScanStatus.Type => ({ uploadToken, status, assetId });

    const readUploadPublication = SqlSchema.findOneOption({
      Request: AssetUploadPublicationRequest,
      Result: AssetUploadPublication,
      execute: ({ organizationId, uploadToken }) =>
        sql`SELECT execution_id, asset_id FROM asset_upload_publications
            WHERE organization_id = ${organizationId} AND upload_token = ${uploadToken}`,
    });

    const signPart = Effect.fn("Assets.signPart")(function* ({
      key,
      partNumber,
    }: {
      key: ScanKey;
      partNumber: number;
    }) {
      const intent = yield* getUploadIntent(key);
      yield* validateUpload(intent, options);
      if (
        direct ||
        !intent.presignedParts ||
        !intent.multipartUploadId ||
        !intent.partSize ||
        !intent.partChecksums ||
        !Schema.is(AssetPartNumber)(partNumber) ||
        partNumber > intent.partChecksums.length ||
        Option.isSome(yield* readUploadPublication(key))
      )
        return yield* new AssetUploadInvalid({
          message: "Invalid presigned upload part",
        });
      return yield* storage.signPart(
        multipartKey(key),
        intent.multipartUploadId,
        partNumber,
        Math.min(
          intent.partSize,
          intent.byteSize - (partNumber - 1) * intent.partSize,
        ),
      );
    });

    const putUpload = Effect.fn("Assets.putUpload")(function* ({
      key,
      partNumber,
      assetId,
      contentType,
      contentLength,
      body,
    }: {
      key: ScanKey;
      partNumber?: number;
      /** Only replacements have a target asset before publication. */
      assetId?: string;
      contentType: string;
      contentLength?: string;
      body: Stream.Stream<Uint8Array, AssetUploadInvalid>;
    }) {
      const notFound = () =>
        new AssetNotFound({ assetId: assetId ?? key.uploadToken });
      if (!direct) return yield* notFound();
      const intent = yield* getUploadIntent(key).pipe(
        Effect.catchTag("AssetUploadInvalid", () => Effect.fail(notFound())),
      );
      if (
        intent.presignedParts ||
        intent.assetId?.toLowerCase() !== assetId?.toLowerCase() ||
        Option.isSome(yield* readUploadPublication(key))
      )
        return yield* notFound();
      yield* validateUpload(intent, options);
      const count = intent.partChecksums?.length ?? 0;
      if (
        intent.multipartUploadId
          ? !partNumber ||
            !Number.isInteger(partNumber) ||
            partNumber < 1 ||
            partNumber > count ||
            !intent.partSize
          : partNumber !== undefined
      )
        return yield* new AssetUploadInvalid({
          message: "Invalid upload part number",
        });
      const size =
        partNumber && intent.partSize
          ? Math.min(
              intent.partSize,
              intent.byteSize - (partNumber - 1) * intent.partSize,
            )
          : intent.byteSize;
      if (
        contentType !== intent.mimeType ||
        (contentLength !== undefined && contentLength !== String(size))
      )
        return yield* new AssetUploadInvalid({
          message: "Upload headers do not match the file",
        });
      const bytes = yield* readExactBytes(body, size);
      const expected = partNumber
        ? intent.partChecksums?.[partNumber - 1]
        : intent.checksum.toLowerCase();
      if (!bytes || (yield* sha256(bytes)) !== expected)
        return yield* new AssetUploadInvalid({
          message: "Upload size or checksum mismatch",
        });
      if (partNumber && intent.multipartUploadId && intent.partSize)
        return yield* storage.part(
          multipartKey(key),
          intent.multipartUploadId,
          partNumber,
          bytes,
          count,
          intent.byteSize,
          intent.partSize,
        );
      yield* storage.write(stagingKey(key), bytes, intent.mimeType);
    });

    const readFinalization = SqlSchema.findOneOption({
      Request: AssetUploadScanKey,
      Result: Schema.Struct({
        malwareRequired: dialect.boolean,
        phase: AssetUploadPhase,
      }).annotate({ identifier: "AssetUploadFinalizationState" }),
      execute: ({ organizationId, createdBy, uploadToken }) =>
        sql`SELECT malware_required, phase FROM asset_upload_intents
          WHERE organization_id = ${organizationId} AND actor_id = ${createdBy}
            AND upload_token = ${uploadToken}`,
    });

    const getUploadScan = Effect.fn("Assets.getUploadScan")(function* (
      input: ScanKey,
    ) {
      const key = yield* Schema.decodeEffect(AssetUploadScanKey)(input);
      const finalization = Option.getOrUndefined(yield* readFinalization(key));
      const id = yield* FinalizeAssetUploadV1.executionId(key);
      const receipt = yield* readUploadPublication(key);
      if (Option.isSome(receipt) && receipt.value.executionId === id)
        return uploadStatus(
          key.uploadToken,
          "published",
          receipt.value.assetId,
        );
      const result = yield* FinalizeAssetUploadV1.poll(id);
      // The engine returns None for both an unfinished run and an unknown ID.
      if (Option.isNone(result) || result.value._tag !== "Complete")
        return {
          ...uploadStatus(key.uploadToken, "pending"),
          ...(finalization ? { phase: finalization.phase } : {}),
        } satisfies typeof AssetUploadProgressSchema.Type;
      return Exit.isSuccess(result.value.exit)
        ? result.value.exit.value
        : uploadStatus(key.uploadToken, "failed");
    });

    const queueUploadScan = Effect.fn("Assets.queueUploadScan")(function* ({
      organizationId,
      createdBy,
      payload,
    }: {
      organizationId: string;
      createdBy: string;
      payload: AssetUploadCompletionPayload;
    }) {
      const { uploadToken, ...file } = yield* Schema.decodeEffect(
        AssetUploadCompletionPayloadSchema,
      )(payload);
      yield* validateUpload(file, options);
      const key = yield* Schema.decodeEffect(AssetUploadScanKey)({
        organizationId,
        createdBy,
        uploadToken,
      });
      const status = yield* getUploadScan(key);
      if (status.status !== "pending") return status;
      const finalization = Option.getOrUndefined(yield* readFinalization(key));
      if (!scanner && finalization?.malwareRequired !== false)
        return yield* new AssetUploadInvalid({
          message: "Scanned uploads are not configured",
        });
      const exists = yield* storage.exists(
        file.partChecksums ? multipartKey(key) : stagingKey(key),
      );
      if (!exists) {
        // Cleanup can delete the object between the status read and the HEAD.
        const latest = yield* getUploadScan(key);
        if (latest.status !== "pending") return latest;
        const intent = file.partChecksums
          ? yield* getUploadIntent(key)
          : undefined;
        if (
          intent?.presignedParts &&
          intent.multipartUploadId &&
          intent.partSize &&
          intent.partChecksums
        ) {
          yield* storage.finish(
            multipartKey(key),
            intent.multipartUploadId,
            intent.partChecksums.length,
            intent.partSize,
            intent.byteSize,
          );
        } else
          return yield* new AssetUploadInvalid({
            message:
              "No staged file found; complete the upload before requesting a scan",
          });
      }
      const replacement = payload.assetId
        ? yield* readAsset({ organizationId, assetId: payload.assetId })
        : Option.none();
      yield* FinalizeAssetUploadV1.execute(
        {
          ...key,
          request: {
            payload: file,
            // The stable upload UUID is the row ID for new scanned assets.
            assetId: file.assetId ?? uploadToken,
            previousObjectKey: Option.getOrUndefined(replacement)?.objectKey,
          },
        },
        { discard: true },
      );
      return status;
    });

    const scanSlots = yield* Semaphore.make(2);
    const zipSlot = yield* Semaphore.make(1);
    const readVerifiedUpload = Effect.fn("Assets.readVerifiedUpload")(
      function* (key: ScanKey, payload: typeof AssetUploadPayloadSchema.Type) {
        yield* validateUpload(payload, options);
        const bytes = yield* readObject(stagingKey(key)).pipe(
          Effect.flatMap((body) => readExactBytes(body, payload.byteSize)),
          Effect.timeout("60 seconds"),
        );
        if (!bytes || (yield* sha256(bytes)) !== payload.checksum.toLowerCase())
          return Option.none();
        return Option.some(bytes);
      },
    );
    const validateAndPublishUpload = Effect.fn(
      "Assets.validateAndPublishUpload",
    )(
      function* (key: ScanKey, request: Finalization, executionId: string) {
        const { organizationId, createdBy, uploadToken } = key;
        const { payload, assetId, previousObjectKey } = request;
        const objectKey = payload.partChecksums
          ? multipartKey(key)
          : scannedKey(organizationId, executionId);
        const scope = { organizationId, assetId };
        const invalid = uploadStatus(uploadToken, "invalid");
        const published = uploadStatus(uploadToken, "published", assetId);
        const receiptStatus = (receipt: typeof AssetUploadPublication.Type) =>
          receipt.executionId === executionId
            ? uploadStatus(uploadToken, "published", receipt.assetId)
            : invalid;
        // The durable receipt outlives the temporary intent and scanner config.
        const receipt = yield* readUploadPublication(key);
        if (Option.isSome(receipt)) return receiptStatus(receipt.value);
        const finalization = Option.getOrUndefined(
          yield* readFinalization(key),
        );
        if (!scanner && finalization?.malwareRequired !== false)
          return yield* Effect.fail(
            "An asset scanner is required but not configured",
          );
        yield* validateUpload(payload, options);
        const intent =
          payload.partChecksums ||
          (finalization && payload.mimeType === "application/zip")
            ? yield* getUploadIntent(key)
            : undefined;
        if (
          intent &&
          (intent.zipMode !== payload.zipMode ||
            intent.assetId !== payload.assetId ||
            intent.checksum !== payload.checksum ||
            intent.byteSize !== payload.byteSize ||
            intent.mimeType !== payload.mimeType)
        )
          return invalid;
        if (
          expandsZip(payload) &&
          (!scanner ||
            !finalization ||
            assetId !== (payload.assetId ?? uploadToken))
        )
          return invalid;
        const current = Option.getOrUndefined(yield* readAsset(scope));
        const canPublish = (currentKey: string | undefined) =>
          payload.assetId
            ? previousObjectKey !== undefined &&
              currentKey === previousObjectKey
            : currentKey === undefined;
        if (!canPublish(current?.objectKey)) return invalid;

        let bytes: Uint8Array | undefined;
        let verifiedStream: ReturnType<typeof verifiedMultipart> | undefined;
        let checksum = payload.checksum.toLowerCase();
        if (payload.partChecksums) {
          // Only this intent can write parts. S3 seals the private object on completion.
          if (
            !intent?.multipartUploadId ||
            !intent.partChecksums ||
            !intent.partSize ||
            (yield* storage.size(objectKey)) !== payload.byteSize
          )
            return invalid;
          // Processing reuse keys must distinguish part manifests from whole-file SHA-256.
          checksum = `sha256-parts-v1:${intent.partSize}:${intent.checksum}`;
          if (
            !expandsZip(payload) &&
            (scanner?.scanStream || (!scanner && intent.presignedParts))
          ) {
            verifiedStream = verifiedMultipart(
              readObject(objectKey),
              intent.byteSize,
              intent.partSize,
              intent.partChecksums,
            );
          } else if (scanner) {
            if (payload.byteSize > assetUploadDefaultBytes) return invalid;
            bytes =
              (yield* readExactBytes(
                yield* readObject(objectKey),
                payload.byteSize,
              )) ?? undefined;
            if (!bytes) return invalid;
            for (let i = 0; i < payload.byteSize; i += intent.partSize)
              if (
                (yield* sha256(bytes.subarray(i, i + intent.partSize))) !==
                intent.partChecksums?.[i / intent.partSize]
              )
                return invalid;
          }
        } else {
          const verified = yield* readVerifiedUpload(key, payload);
          if (Option.isNone(verified)) return invalid;
          bytes = verified.value;
        }
        if (!scanner && verifiedStream) {
          const verification = yield* Stream.runDrain(
            verifiedStream.stream,
          ).pipe(Effect.result);
          if (verifiedStream.isInvalid()) return invalid;
          if (verification._tag === "Failure")
            return yield* verification.failure;
        }
        if (scanner) {
          if (finalization)
            yield* sql`UPDATE asset_upload_intents SET phase = 'scanning-malware'
              WHERE upload_token = ${uploadToken} AND organization_id = ${organizationId}
                AND actor_id = ${createdBy}`;
          const scan =
            verifiedStream && scanner.scanStream
              ? scanner.scanStream({
                  stream: verifiedStream.stream,
                  byteSize: payload.byteSize,
                })
              : bytes
                ? scanner.scan({ bytes })
                : undefined;
          if (!scan) return invalid;
          const result = yield* scan.pipe(Effect.result);
          if (verifiedStream?.isInvalid()) return invalid;
          if (result._tag === "Failure") return yield* result.failure;
          const verdict = result.success;
          if (verdict._tag !== "Clean")
            return uploadStatus(
              uploadToken,
              verdict._tag === "Detected" ? "rejected" : "unscannable",
            );
          if (expandsZip(payload)) {
            if (!bytes) return invalid;
            const result = yield* scanZipFolder(
              bytes,
              scanner,
              uploadOptions.maxUploadBytes,
            ).pipe(
              Effect.catchTag("AssetUploadInvalid", () =>
                Effect.succeed({ status: "invalid" } as const),
              ),
            );
            if (result.status !== "clean")
              return uploadStatus(uploadToken, result.status);
          }
        }

        const publishedKey =
          payload.zipMode === "package"
            ? packageKey(organizationId, executionId)
            : objectKey;
        if (payload.zipMode === "package" && payload.partChecksums && bytes)
          checksum = yield* sha256(bytes);
        const values = {
          objectKey: publishedKey,
          checksum,
          name: payload.name,
          mimeType: payload.mimeType,
          byteSize: payload.byteSize,
          updatedAt: now(),
        };
        const write =
          (payload.partChecksums && payload.zipMode !== "package") || !bytes
            ? Effect.void
            : storage
                .write(publishedKey, bytes, payload.mimeType)
                .pipe(Effect.timeout("60 seconds"));
        if (dialect.lock === "writer") {
          yield* write;
          // The receipt follows only a successful compare-and-swap in the same batch.
          const live = payload.partChecksums
            ? sql`AND EXISTS (SELECT 1 FROM asset_upload_intents
            WHERE organization_id=${organizationId} AND actor_id=${createdBy} AND upload_token=${uploadToken}
            AND expires_at > ${databaseNow})`
            : sql``;
          const unused = sql`NOT EXISTS (SELECT 1 FROM asset_upload_publications
            WHERE organization_id = ${organizationId} AND upload_token = ${uploadToken}) ${live}`;
          yield* batch([
            payload.assetId
              ? sql`UPDATE assets SET ${sql.update(values)} WHERE organization_id = ${organizationId}
                  AND id = ${assetId} AND object_key = ${previousObjectKey ?? null} AND ${unused}`
              : sql`INSERT INTO assets (id,organization_id,created_by,object_key,checksum,name,mime_type,byte_size,updated_at)
                  SELECT ${assetId},${organizationId},${createdBy},${publishedKey},${checksum},${payload.name},
                    ${payload.mimeType},${payload.byteSize},${values.updatedAt} WHERE ${unused}
                  ON CONFLICT(id) DO NOTHING`,
            sql`INSERT INTO asset_upload_publications (organization_id,upload_token,execution_id,asset_id)
              SELECT ${organizationId},${uploadToken},${executionId},${assetId} WHERE changes() = 1`,
          ]);
          const committed = yield* readUploadPublication(key);
          if (
            Option.isSome(committed) &&
            committed.value.executionId === executionId
          )
            return published;
          if (!payload.partChecksums || payload.zipMode === "package")
            yield* storage.remove(publishedKey).pipe(Effect.ignore);
          return invalid;
        }
        const result = yield* sql.withTransaction(
          Effect.gen(function* () {
            // Serialize publication for this token, even across actors or targets.
            if (payload.partChecksums) {
              const live =
                yield* sql`SELECT upload_token FROM asset_upload_intents
                WHERE organization_id=${organizationId} AND actor_id=${createdBy} AND upload_token=${uploadToken}
                AND expires_at > ${dialect.name === "pg" ? sql`clock_timestamp()` : databaseNow} FOR UPDATE`;
              if (!live.length) return invalid;
            } else if (dialect.lock === "row")
              yield* sql`SELECT upload_token FROM asset_upload_intents
              WHERE organization_id = ${organizationId} AND upload_token = ${uploadToken} FOR UPDATE`;
            else
              yield* sql`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify(
                [
                  "asset-upload-publication",
                  organizationId,
                  uploadToken.toLowerCase(),
                ],
              )}, 0))`;
            const committed = yield* readUploadPublication(key);
            if (Option.isSome(committed)) return receiptStatus(committed.value);
            const locked = Option.getOrUndefined(yield* lockAsset(scope));
            if (!canPublish(locked?.objectKey)) return invalid;
            if (payload.assetId) {
              yield* sql`UPDATE assets SET ${sql.update(values)}
                      WHERE organization_id = ${organizationId} AND id = ${assetId}`;
            } else {
              const insert = sql`INSERT INTO assets ${sql.insert({
                ...values,
                id: assetId,
                organizationId,
                createdBy,
              })}`;
              if (!returning) yield* insert;
              else if (
                !(yield* sql`${insert} ON CONFLICT (id) DO NOTHING RETURNING id`)
                  .length
              )
                return invalid;
            }
            yield* write;
            yield* sql`INSERT INTO asset_upload_publications ${sql.insert({
              organizationId,
              uploadToken,
              executionId,
              assetId,
            })}`;
            return published;
          }),
        );
        return result;
      },
      (effect, _key, request) =>
        scanSlots.withPermit(
          expandsZip(request.payload) ? zipSlot.withPermit(effect) : effect,
        ),
    );

    const deleteStagedUpload = Effect.fn("Assets.deleteStagedUpload")(
      (key: ScanKey) =>
        Effect.gen(function* () {
          yield* storage.remove(stagingKey(key));
          const intent = yield* getUploadIntent(key).pipe(
            Effect.catchTag("AssetUploadInvalid", () => Effect.void),
          );
          if (
            intent?.multipartUploadId &&
            (expandsZip(intent) ||
              Option.isNone(yield* readUploadPublication(key)))
          )
            yield* storage.remove(multipartKey(key));
        }).pipe(Effect.timeout("30 seconds")),
    );

    const processScannedUpload = Effect.fn("Assets.processScannedUpload")(
      function* (
        organizationId: string,
        request: Finalization,
        executionId: string,
        uploadToken?: string,
      ) {
        const asset = yield* readAsset({
          organizationId,
          assetId: request.assetId,
        });
        if (
          Option.isSome(asset) &&
          asset.value.objectKey ===
            (request.payload.zipMode === "package"
              ? packageKey(organizationId, executionId)
              : request.payload.partChecksums
                ? `organizations/${organizationId}/multipart/${uploadToken}`
                : scannedKey(organizationId, executionId))
        ) {
          if (
            request.previousObjectKey &&
            request.previousObjectKey !== asset.value.objectKey
          )
            yield* storage
              .remove(request.previousObjectKey)
              .pipe(Effect.timeout("30 seconds"), Effect.ignore);
          yield* startProcessing(asset.value);
        }
      },
    );

    const readPackage = Effect.fn("Assets.readPackage")(
      function* (scope: typeof AssetRequestSchema.Type, path?: string) {
        const found = yield* readAsset(scope);
        if (Option.isNone(found))
          return yield* new AssetNotFound({ assetId: scope.assetId });
        const { byteSize, objectKey, checksum, mimeType, name } = found.value;
        if (
          !objectKey.startsWith(packageKey(scope.organizationId, "")) ||
          mimeType !== "application/zip" ||
          byteSize < 1 ||
          byteSize > zipByteLimit
        )
          return yield* new AssetUploadInvalid({
            message: "Expected a scanned ZIP package",
          });
        const invalid = new AssetUploadInvalid({
          message: "ZIP content does not match the stored asset",
        });
        const bytes = yield* readObject(objectKey).pipe(
          Effect.flatMap((body) => readExactBytes(body, byteSize)),
          Effect.timeout("60 seconds"),
        );
        if (!bytes || (yield* sha256(bytes)) !== checksum)
          return yield* invalid;
        const folder = yield* unpackZip(bytes, path);
        return {
          name: name.replace(/\.zip$/i, "") || scope.assetId,
          ...folder,
        };
      },
      (effect) => zipSlot.withPermit(effect),
    );
    const openPackageFile = Effect.fn("Assets.openPackageFile")(function* ({
      path,
      ...scope
    }: typeof AssetRequestSchema.Type & { readonly path: string }) {
      const folder = yield* readPackage(
        scope,
        yield* Schema.decodeEffect(AssetZipPath)(path),
      );
      const file = folder.files[0];
      if (!file) return yield* new AssetNotFound({ assetId: scope.assetId });
      return file;
    });

    const download = Effect.fn("Assets.download")(function* ({
      organizationId,
      assetId,
    }: {
      organizationId: string;
      assetId: string;
    }) {
      const found = yield* readAsset({ organizationId, assetId });
      if (Option.isNone(found)) return yield* new AssetNotFound({ assetId });
      const asset = found.value;
      return {
        url: direct
          ? `/api/assets/${asset.id}/file`
          : yield* storage.downloadUrl(asset.objectKey),
      };
    });

    const openFile = Effect.fn("Assets.openFile")(function* ({
      organizationId,
      assetId,
      range,
    }: {
      organizationId: string;
      assetId: string;
      range?: string;
    }) {
      const found = yield* readAsset({ organizationId, assetId });
      if (Option.isNone(found)) return yield* new AssetNotFound({ assetId });
      const { name, mimeType, byteSize, objectKey } = found.value;
      const part = resolveAssetRange(range, byteSize);
      if (part === null) return { byteSize, unsatisfiable: true } as const;
      const body = yield* storage.read(objectKey, part);
      return {
        name,
        mimeType,
        byteSize,
        part,
        unsatisfiable: false as const,
        body: Stream.toReadableStream(
          body.pipe(Stream.map((chunk) => new Uint8Array(chunk))),
        ),
      };
    });
    const downloadAttachment = Effect.fn("Assets.downloadAttachment")(
      function* (input: { organizationId: string; assetId: string }) {
        const file = yield* openFile({
          organizationId: input.organizationId,
          assetId: input.assetId,
        });
        if (file.unsatisfiable)
          return yield* new AssetStorageError({ message: "Invalid file size" });
        return { name: file.name, body: file.body };
      },
    );

    const readText = Effect.fn("Assets.readText")(function* ({
      organizationId,
      assetId,
      maxBytes,
    }: {
      organizationId: string;
      assetId: string;
      maxBytes: number;
    }) {
      if (!limits) return undefined;
      const found = yield* readAsset({ organizationId, assetId });
      if (Option.isNone(found) || maxBytes <= 0) return undefined;
      const asset = found.value;
      const foundProcessing = yield* SqlSchema.findOneOption({
        Request: AssetRowSchema,
        Result: processingRow,
        execute: (asset) =>
          sql`SELECT * FROM asset_processings WHERE asset_id = ${asset.id} AND checksum = ${asset.checksum} AND mime_type = ${asset.mimeType} AND processor_version = ${limits.processorVersion} LIMIT 1`,
      })(asset);
      if (
        Option.isNone(foundProcessing) ||
        foundProcessing.value.status === "pending"
      ) {
        yield* startProcessing(asset);
        return undefined;
      }
      const processing = foundProcessing.value;
      if (processing.status !== "completed") return undefined;
      if (processing.content === null) return undefined;
      return {
        id: asset.id,
        name: asset.name,
        mimeType: asset.mimeType,
        ...limitTextBytes(processing.content, maxBytes),
      };
    });

    const retrieval = yield* makeRetrieval({
      batchOnly,
      processorVersion: limits?.processorVersion ?? null,
      supports: processor?.supports,
      startProcessing,
    });

    const extractForWorkflow = Effect.fn("Assets.extractForWorkflow")(
      function* (processingId: string) {
        if (!processor || !limits)
          return yield* Effect.fail("Asset indexing is disabled");
        const processing = yield* readProcessing({ processingId });
        if (Option.isNone(processing))
          return yield* Effect.fail("Asset processing not found");
        const asset = yield* SqlSchema.findOneOption({
          Request: AssetProcessingSchema,
          Result: assetRow,
          execute: ({ assetId }) =>
            sql`SELECT * FROM assets WHERE id = ${assetId}`,
        })(processing.value);
        if (Option.isNone(asset))
          return yield* Effect.fail("Asset processing not found");
        const row = { processing: processing.value, asset: asset.value };
        if (
          row.asset.checksum !== row.processing.checksum ||
          row.asset.mimeType !== row.processing.mimeType ||
          row.processing.processorVersion !== limits.processorVersion
        ) {
          return yield* Effect.fail("Asset changed before processing started");
        }
        const running = yield* SqlSchema.findOneOption({
          Request: AssetProcessingIdSchema,
          Result: processingRow,
          execute: ({ processingId }) => {
            const update = sql`UPDATE asset_processings SET status = 'running', started_at = ${now()}, failure = NULL WHERE id = ${processingId} AND status = 'pending'`;
            return !returning
              ? sql.withTransaction(
                  update.pipe(
                    Effect.andThen(
                      sql`SELECT * FROM asset_processings WHERE id = ${processingId} AND status = 'running'`,
                    ),
                  ),
                )
              : sql`${update} RETURNING *`;
          },
        })({ processingId });
        if (Option.isNone(running) && row.processing.status !== "running") {
          return yield* Effect.fail(
            `Cannot process an asset in ${row.processing.status} state`,
          );
        }
        const tooLarge = () => "Document exceeds the extraction size limit";
        if (row.asset.byteSize > limits.maxInputBytes) {
          return yield* Effect.fail(
            "Document exceeds the extraction size limit",
          );
        }
        const document = yield* semaphore.withPermit(
          Effect.gen(function* () {
            const body = yield* readObject(row.asset.objectKey).pipe(
              Effect.mapError((error) => error.message),
            );
            const bytes = yield* collectFileBytes(
              boundFileBytes(
                body.pipe(Stream.mapError((error) => String(error))),
                limits.maxInputBytes,
                tooLarge,
              ),
            );
            return yield* processor.extract({
              bytes,
              mimeType: row.asset.mimeType,
              fileName: row.asset.name,
            });
          }),
        );
        const extracted = {
          content: document.content,
          contentByteSize: new TextEncoder().encode(document.content)
            .byteLength,
          truncated: false,
        };
        if (!document.content.trim())
          return yield* new AssetExtractionFailed({
            message: "Document extraction returned no readable content",
          });
        if (extracted.contentByteSize > limits.maxOutputBytes)
          return yield* new AssetExtractionFailed({
            message:
              "Extracted document exceeds the output size limit; no partial text was stored",
          });
        return yield* Schema.decodeEffect(AssetIndexedTextSchema)({
          ...extracted,
          chunks: document.chunks,
        }).pipe(
          Effect.mapError(
            () =>
              new AssetExtractionFailed({
                message:
                  "Extraction did not produce valid bounded searchable chunks",
              }),
          ),
        );
      },
    );

    const persistProcessing = Effect.fn("Assets.persistProcessing")(function* (
      processingId: string,
      extracted: typeof AssetIndexedTextSchema.Type,
    ) {
      const found = yield* readProcessing({ processingId });
      if (Option.isNone(found))
        return yield* Effect.fail("Asset processing not found");
      const asset = yield* SqlSchema.findOneOption({
        Request: AssetProcessingSchema,
        Result: assetRow,
        execute: ({ assetId }) =>
          sql`SELECT * FROM assets WHERE id = ${assetId}`,
      })(found.value);
      if (Option.isNone(asset))
        return yield* Effect.fail("Asset processing not found");
      const processing = {
        processing: found.value,
        checksum: asset.value.checksum,
      };
      if (processing.processing.status === "completed") return;
      if (extracted.truncated)
        return yield* Effect.fail(
          "Refusing to persist incomplete extracted text",
        );
      if (
        processing.processing.status !== "running" ||
        processing.checksum !== processing.processing.checksum
      ) {
        return yield* Effect.fail("Asset changed while processing");
      }
      if (dialect.lock === "writer") {
        if (processing.processing.processorVersion !== limits?.processorVersion)
          return yield* Effect.fail("Asset changed while processing");
        const validated = yield* Schema.decodeEffect(AssetIndexedTextSchema)(
          extracted,
        );
        const chunks = yield* Effect.forEach(
          validated.chunks,
          Effect.fnUntraced(function* (chunk) {
            return { ...chunk, id: yield* random.uuidV4() };
          }),
        );
        const active = sql`EXISTS (SELECT 1 FROM asset_processings p JOIN assets a ON a.id = p.asset_id
          WHERE p.id = ${processingId} AND p.status = 'running' AND p.checksum = a.checksum AND p.mime_type = a.mime_type)`;
        const statements = Array.chunksOf(chunks, 20).map(
          (group) =>
            sql`INSERT INTO asset_chunks (id, processing_id, ordinal, content, heading_path, byte_start, byte_end, first_page, last_page)
            SELECT value->>'id', ${processingId}, value->>'ordinal', value->>'content', value->>'headingPath',
              value->>'byteStart', value->>'byteEnd', value->>'firstPage', value->>'lastPage'
            FROM json_each(${JSON.stringify(group)}) WHERE ${active}`,
        );
        const results = yield* batch([
          ...statements,
          sql`UPDATE asset_processings SET status='completed', content=${validated.content},
            content_byte_size=${validated.contentByteSize}, truncated=0, failure=NULL, completed_at=${now()}
            WHERE id=${processingId} AND ${active} RETURNING id`,
        ]);
        if (!results.at(-1)?.length) {
          const latest = yield* readProcessing({ processingId });
          if (Option.getOrUndefined(latest)?.status !== "completed")
            return yield* Effect.fail("Asset changed while processing");
        }
        return;
      }
      yield* sql.withTransaction(
        Effect.gen(function* () {
          // Lock the asset before the processing record, matching replacement's lock order.
          const [asset] = yield* sql`SELECT id FROM assets
          WHERE id = ${processing.processing.assetId} AND checksum = ${processing.processing.checksum}
            AND mime_type = ${processing.processing.mimeType}
          FOR UPDATE`;
          if (
            !asset ||
            processing.processing.processorVersion !== limits?.processorVersion
          )
            return yield* Effect.fail("Asset changed while processing");
          const [current] =
            yield* sql`SELECT id FROM asset_processings WHERE id = ${processingId} AND status = 'running' FOR UPDATE`;
          if (!current) return;
          const validated = yield* Schema.decodeEffect(AssetIndexedTextSchema)(
            extracted,
          );
          yield* sql`DELETE FROM asset_chunks WHERE processing_id = ${processingId}`;
          for (
            let offset = 0;
            offset < validated.chunks.length;
            offset += 100
          ) {
            const chunks = yield* Effect.forEach(
              validated.chunks.slice(offset, offset + 100),
              Effect.fnUntraced(function* (chunk) {
                return { ...chunk, processingId, id: yield* random.uuidV4() };
              }),
            );
            if (Array.isArrayNonEmpty(chunks)) {
              yield* sql`INSERT INTO asset_chunks ${sql.insert(chunks)}`;
            }
          }
          yield* sql`UPDATE asset_processings SET status = 'completed', content = ${validated.content}, content_byte_size = ${validated.contentByteSize}, truncated = false, failure = NULL, completed_at = ${now()} WHERE id = ${processingId} AND status = 'running'`;
        }),
      );
    });

    const remove = Effect.fn("Assets.remove")(function* ({
      organizationId,
      assetId,
    }: {
      organizationId: string;
      assetId: string;
    }) {
      const removed = yield* SqlSchema.findOneOption({
        Request: AssetRequestSchema,
        Result: assetRow,
        execute: ({ organizationId, assetId }) => {
          const statement = sql`DELETE FROM assets WHERE id = ${assetId} AND organization_id = ${organizationId}`;
          const remove = !returning
            ? sql.withTransaction(
                sql`SELECT * FROM assets WHERE id = ${assetId} AND organization_id = ${organizationId} FOR UPDATE`.pipe(
                  Effect.tap(() => statement),
                ),
              )
            : sql`${statement} RETURNING *`;
          return remove.pipe(
            Effect.mapError((error) => {
              const referenced =
                dialect.name === "mysql"
                  ? Schema.is(MysqlForeignKeyViolation)(error.reason.cause)
                  : dialect.name === "sqlite"
                    ? Schema.is(SQLiteForeignKeyViolation)(error.reason.cause)
                    : error.reason._tag === "ConstraintError" &&
                      Schema.is(PostgresForeignKeyViolationSchema)(
                        error.reason.cause,
                      );
              return referenced ? new AssetInUse({ assetId }) : error;
            }),
          );
        },
      })({ organizationId, assetId });
      if (Option.isNone(removed)) return yield* new AssetNotFound({ assetId });
      yield* storage.remove(removed.value.objectKey);
      return removed.value;
    });

    return {
      uploadOptions,
      list,
      query,
      stats,
      rename,
      createUpload,
      cleanupExpiredUploads,
      beginUpload,
      putUpload,
      signPart,
      getUploadIntent,
      completeUpload,
      queueUploadScan,
      getUploadScan,
      validateAndPublishUpload,
      deleteStagedUpload,
      processScannedUpload,
      download,
      openFile,
      readZipFolder: (scope: typeof AssetRequestSchema.Type) =>
        readPackage(scope),
      openPackageFile,
      mode: options.mode ?? "presigned",
      downloadAttachment,
      readText,
      ...retrieval,
      remove,
      extractForWorkflow: (processingId: string) =>
        extractForWorkflow(processingId).pipe(
          Effect.mapError((error) => String(error)),
        ),
      persistProcessing: (
        processingId: string,
        extracted: typeof AssetIndexedTextSchema.Type,
      ) =>
        persistProcessing(processingId, extracted).pipe(
          Effect.mapError((error) => String(error)),
        ),
      failProcessing: (processingId: string, failure: string) =>
        failProcessing(processingId, failure).pipe(
          Effect.mapError((error) => String(error)),
        ),
    };
  });

export class Assets extends Context.Service<
  Assets,
  Effect.Success<ReturnType<typeof make>>
>()("Assets") {
  static readonly apiLayer = (access: AssetsAuthorization = AssetsAccess) =>
    makeAssetsApiLayer(this, access);
  static readonly apiHandlers = (access: AssetsAuthorization = AssetsAccess) =>
    makeAssetsHandlers(this, access);

  private static readonly buildLayer = <SE, SR, PE, PR>(
    options: AssetsOptions<SE, SR, PE, PR>,
    migrate: boolean,
  ) =>
    Layer.effect(
      this,
      Effect.gen(function* () {
        if (options.partSize !== undefined)
          yield* Schema.decodeEffect(AssetPartSize)(options.partSize);
        if (options.maxUploadBytes !== undefined)
          yield* Schema.decodeEffect(AssetUploadSizeSchema)(
            options.maxUploadBytes,
          );
        if (migrate) yield* migrateAssetsWith(options);
        const scanners = yield* Effect.forEach(
          options.scanners ?? [],
          (layer) =>
            Layer.build(layer).pipe(
              Effect.map((context) => Context.get(context, AssetScanner)),
            ),
        );
        const processor = options.processor
          ? Context.get(yield* Layer.build(options.processor), AssetProcessing)
          : undefined;
        if (
          (options.maxUploadBytes ?? 0) > assetUploadDefaultBytes &&
          scanners.some((s) => !s.scanStream)
        )
          return yield* new AssetStorageError({
            message:
              "Uploads above 100 MiB require scanStream on every configured scanner",
          });
        if (
          scanners.some(
            (s) =>
              s.maxScanBytes !== undefined &&
              s.maxScanBytes <
                (options.maxUploadBytes ?? assetUploadDefaultBytes),
          )
        )
          return yield* new AssetStorageError({
            message: "Configured scanner limit is smaller than maxUploadBytes",
          });
        return yield* make(
          options,
          yield* makeS3Storage(options),
          processor,
          Array.isArrayNonEmpty(scanners)
            ? combineAssetScanners(scanners)
            : undefined,
        );
      }),
    );

  static readonly layerWithoutMigrations = <
    SE = never,
    SR = never,
    PE = never,
    PR = never,
  >(
    options: AssetsOptions<SE, SR, PE, PR> = {},
  ) => this.buildLayer(options, false);

  static readonly layerWith = <SE = never, SR = never, PE = never, PR = never>(
    options: AssetsOptions<SE, SR, PE, PR>,
  ) => this.buildLayer(options, true);

  /** Static S3 credentials. Use layerWith for refreshable credential providers. */
  static readonly layerS3 = <SE = never, SR = never, PE = never, PR = never>(
    config: S3Config,
    options: Omit<AssetsOptions<SE, SR, PE, PR>, "bucket"> & {
      readonly migrate?: boolean;
    } = {},
  ) =>
    Layer.unwrap(
      Effect.gen(function* () {
        const {
          bucketName,
          endpoint,
          region,
          accessKeyId,
          secretAccessKey,
          sessionToken,
        } = yield* Schema.decodeEffect(S3Config)(config).pipe(
          // Schema errors may include the input, which contains secrets.
          Effect.mapError(
            () =>
              new AssetStorageError({ message: "Invalid S3 configuration" }),
          ),
        );
        const credentials = Effect.succeed({
          accessKeyId: Redacted.make(accessKeyId),
          secretAccessKey: Redacted.make(secretAccessKey),
          sessionToken:
            sessionToken === undefined
              ? undefined
              : Redacted.make(sessionToken),
          region,
        });
        const { migrate = true, ...services } = options;
        return Assets.buildLayer(
          { ...services, bucket: bucketName },
          migrate,
        ).pipe(
          Layer.provide(
            Layer.mergeAll(
              Layer.succeed(S3Credentials, credentials),
              // URL adds a trailing slash at the origin. Distilled appends /bucket/key.
              Layer.succeed(
                S3Endpoint,
                Effect.succeed(endpoint?.href.replace(/\/+$/, "")),
              ),
              FetchHttpClient.layer,
            ),
          ),
        );
      }),
    );

  // Keep the published Assets.layer value usable with Layer.provide and .pipe
  // while also allowing Assets.layer({ mode: "direct" }).
  static readonly layer = (() => {
    const defaults = this.layerWith({});
    const configure = <SE = never, SR = never, PE = never, PR = never>(
      options: AssetsOptions<SE, SR, PE, PR> = {},
    ) => this.layerWith(options);
    return Object.defineProperties(
      Object.assign(configure, defaults),
      Object.getOwnPropertyDescriptors(Object.getPrototypeOf(defaults)),
    );
  })();
}
