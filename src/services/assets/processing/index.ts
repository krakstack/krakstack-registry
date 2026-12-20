import { Context, Effect, Schema } from "effect";
import type { AssetExtractedChunkSchema } from "../api.schema.js";

const PositiveInt = Schema.Int.check(Schema.isGreaterThan(0));
export const AssetProcessingLimitsSchema = Schema.Struct({
  processorVersion: PositiveInt,
  maxInputBytes: PositiveInt.check(
    Schema.isLessThanOrEqualTo(100 * 1024 * 1024),
  ),
  maxOutputBytes: PositiveInt.check(
    Schema.isLessThanOrEqualTo(100 * 1024 * 1024),
  ),
  concurrency: PositiveInt.check(Schema.isLessThanOrEqualTo(64)),
}).annotate({ identifier: "AssetProcessingLimits" });

export const defaultAssetProcessingLimits = {
  maxInputBytes: 20 * 1024 * 1024,
  maxOutputBytes: 20 * 1024 * 1024,
  concurrency: 2,
};

export interface AssetProcessor {
  readonly limits: typeof AssetProcessingLimitsSchema.Type;
  readonly supports: (mimeType: string) => boolean;
  readonly extract: (input: {
    readonly bytes: Uint8Array;
    readonly mimeType: string;
    readonly fileName: string;
  }) => Effect.Effect<
    {
      readonly content: string;
      readonly chunks: ReadonlyArray<typeof AssetExtractedChunkSchema.Type>;
    },
    string
  >;
}

export class AssetProcessing extends Context.Service<
  AssetProcessing,
  AssetProcessor
>()("@krak-stack/registry/Assets/Processing") {}
