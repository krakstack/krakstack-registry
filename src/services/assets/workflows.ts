import { Cause, Effect, Layer, Schedule, Schema } from "effect";
import { Activity, DurableClock } from "effect/workflow";
import {
  AssetExtractedTextSchema,
  AssetIndexedTextSchema,
  AssetUploadScanStatus,
} from "./api.schema.js";

import { Assets } from "./index.js";
import {
  CleanupAssetUploadV1,
  ExpireAssetUploadV1,
  FinalizeAssetUploadV1,
  ProcessAssetDocumentV1,
  ProcessAssetDocumentV2,
} from "./workflow.js";

const failureMessage = (cause: unknown) =>
  cause instanceof Error ? cause.message : String(cause);

const legacyWorkflowLayer = ProcessAssetDocumentV1.toLayer(({ processingId }) =>
  Effect.gen(function* () {
    const assets = yield* Assets;
    yield* Effect.gen(function* () {
      yield* Activity.make({
        name: "ExtractAssetDocumentTextV1",
        success: AssetExtractedTextSchema,
        error: Schema.String,
        execute: assets.extractForWorkflow(processingId),
      });
      yield* Activity.make({
        name: "PersistAssetDocumentTextV1",
        error: Schema.String,
        // V1's cached result can contain clipped text and no index. Never mark
        // it searchable. Access schedules a new V2 run for processor version 4.
        execute: Effect.fail(
          "Legacy extraction requires reprocessing with the current processor",
        ),
      });
    }).pipe(
      Effect.catchCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.interrupt
          : assets
              .failProcessing(processingId, failureMessage(cause))
              .pipe(Effect.orDie),
      ),
    );
  }),
);

const indexedWorkflowLayer = ProcessAssetDocumentV2.toLayer(
  ({ processingId }) =>
    Effect.gen(function* () {
      const assets = yield* Assets;
      yield* Effect.gen(function* () {
        const extracted = yield* Activity.make({
          name: "ExtractAssetDocumentChunksV2",
          success: AssetIndexedTextSchema,
          error: Schema.String,
          execute: assets.extractForWorkflow(processingId),
        });
        yield* Activity.make({
          name: "PersistAssetDocumentChunksV2",
          error: Schema.String,
          execute: assets.persistProcessing(processingId, extracted),
        });
      }).pipe(
        Effect.catchCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.interrupt
            : assets
                .failProcessing(processingId, failureMessage(cause))
                .pipe(Effect.orDie),
        ),
      );
    }),
);

export const assetProcessingWorkflowLayer = Layer.merge(
  legacyWorkflowLayer,
  indexedWorkflowLayer,
);

const finalizeUploadLayer = FinalizeAssetUploadV1.toLayer(
  ({ request, ...key }, executionId) =>
    Effect.gen(function* () {
      const assets = yield* Assets;
      let status: typeof AssetUploadScanStatus.Type = {
        uploadToken: key.uploadToken,
        status: "failed",
        assetId: null,
      };
      if (!request) return status;
      const retryDelays = [
        "15 seconds",
        "1 minute",
        "5 minutes",
        "15 minutes",
      ] as const;
      for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
        const delay = retryDelays[attempt];
        const result = yield* Activity.make({
          name: `ValidateAssetUploadV1-${attempt}`,
          success: AssetUploadScanStatus,
          error: Schema.String,
          execute: assets
            .validateAndPublishUpload(key, request, executionId)
            .pipe(
              Effect.mapError(
                () => "Could not validate and publish asset upload",
              ),
              Effect.tapError(Effect.logWarning),
            ),
        }).pipe(Effect.option);
        if (result._tag === "Some") {
          status = result.value;
          break;
        }
        if (!delay) break;
        yield* DurableClock.sleep({
          name: `AssetUploadScanRetryV1-${attempt}`,
          duration: delay,
          inMemoryThreshold: 0,
        });
      }
      yield* CleanupAssetUploadV1.execute(key, {
        discard: true,
        detached: true,
      });
      if (status.status === "published") {
        yield* Activity.make({
          name: "ProcessPublishedUploadV1",
          error: Schema.String,
          execute: assets
            .processScannedUpload(
              key.organizationId,
              request,
              executionId,
              key.uploadToken,
            )
            .pipe(
              Effect.mapError(
                () => "Could not schedule extraction for scanned asset",
              ),
              Effect.tapError(Effect.logWarning),
              Effect.retry(Schedule.spaced("30 seconds")),
            ),
        }).pipe(Effect.orDie);
      }
      return status;
    }),
);

const cleanupUploadLayer = CleanupAssetUploadV1.toLayer((key) =>
  Effect.gen(function* () {
    const assets = yield* Assets;
    yield* Activity.make({
      name: "DeleteStagedAssetUploadV1",
      execute: assets.getUploadScan(key).pipe(
        // Completion retries must be able to read the verdict before we delete.
        Effect.repeat({
          schedule: Schedule.spaced("1 second"),
          until: ({ status }) => status !== "pending",
        }),
        Effect.timeout("60 seconds"),
        Effect.andThen(assets.deleteStagedUpload(key)),
        Effect.tapError((error) =>
          Effect.logWarning("Could not delete staged asset upload", error),
        ),
        Effect.ignore,
      ),
    });
  }),
);

const expireUploadLayer = ExpireAssetUploadV1.toLayer((key) =>
  Effect.gen(function* () {
    const assets = yield* Assets;
    for (let attempt = 0; ; attempt++) {
      yield* DurableClock.sleep({
        name: `WaitForAssetExpiryV1-${attempt}`,
        duration: attempt === 0 ? "24 hours" : "5 minutes",
        inMemoryThreshold: 0,
      });
      const done = yield* Activity.make({
        name: `ExpireAssetUploadIntentV1-${attempt}`,
        success: Schema.Boolean,
        execute: assets.expireUpload(key).pipe(
          Effect.tapError(Effect.logWarning),
          Effect.orElseSucceed(() => false),
        ),
      });
      if (done) return;
    }
  }),
);

export const assetUploadScanWorkflowLayer = Layer.mergeAll(
  finalizeUploadLayer,
  cleanupUploadLayer,
  expireUploadLayer,
);

/** Register the connected upload and document processing workflows for either Assets layer. */
export const assetWorkflowsLayer = Layer.merge(
  assetProcessingWorkflowLayer,
  assetUploadScanWorkflowLayer,
);
