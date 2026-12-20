import { extract, ExtractInputKind } from "@xberg-io/xberg";
import { Context, Effect, Layer } from "effect";
import { contextualizeChunks } from "./chunks.js";
import {
  defaultAssetProcessingOptions,
  PROCESSABLE_MIME_TYPES,
  type AssetProcessingOptions,
} from "./schema.js";
import { AssetProcessing } from "../index.js";

export type { AssetProcessingOptions as XbergProcessingOptions } from "./schema.js";

export class XbergProcessing extends Context.Service<XbergProcessing>()(
  "@krak-stack/registry/Assets/XbergProcessing",
  {
    make: (options: Partial<AssetProcessingOptions> = {}) =>
      Effect.sync(() => {
        const defaults = defaultAssetProcessingOptions.extraction;
        const config = {
          ...defaults,
          ...options.extraction,
          chunking: { ...defaults.chunking, ...options.extraction?.chunking },
        };
        return AssetProcessing.of({
          limits: { ...defaultAssetProcessingOptions, ...options },
          supports: (mimeType) => PROCESSABLE_MIME_TYPES.has(mimeType),
          extract: Effect.fn("XbergProcessing.extract")(function* ({
            bytes,
            mimeType,
          }) {
            const output = yield* Effect.tryPromise({
              try: () =>
                extract(
                  { kind: ExtractInputKind.Bytes, bytes, mimeType },
                  config,
                ),
              catch: (cause) =>
                cause instanceof Error
                  ? cause.message
                  : "Document extraction failed",
            });
            const document = output.results?.[0];
            if (!document?.content)
              return yield* Effect.fail(
                output.errors?.[0]?.message ??
                  "Document extraction returned no readable content",
              );
            return {
              content: document.content,
              chunks: contextualizeChunks(document.chunks ?? []),
            };
          }),
        });
      }),
  },
) {
  static readonly layerWith = (options: Partial<AssetProcessingOptions>) =>
    Layer.effect(AssetProcessing, this.make(options));

  static readonly layer = Layer.effect(AssetProcessing, this.make());
}
