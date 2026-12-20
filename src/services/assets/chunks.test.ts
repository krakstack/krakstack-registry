import { describe, expect, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import {
  AssetProcessing,
  AssetProcessingLimitsSchema,
} from "./processing/index.js";
import { XbergProcessing } from "./processing/xberg/index.js";
import { defaultAssetProcessingOptions } from "./processing/xberg/schema.js";
import { AssetIndexedTextSchema } from "./api.schema.js";

describe("native asset chunks", () => {
  it.effect(
    "preserves heading and table context across native continuation chunks",
    () =>
      Effect.gen(function* () {
        const content =
          "# Fees\n\n| Product | Fee |\n| --- | --- |\n" +
          Array.from(
            { length: 200 },
            (_, i) => `| plan${i} | ${i} dollars |`,
          ).join("\n");
        const processor = yield* AssetProcessing;
        expect(processor.limits.concurrency).toBe(1);
        const { chunks } = yield* processor.extract({
          bytes: new TextEncoder().encode(content),
          fileName: "fees.md",
          mimeType: "text/markdown",
        });
        expect(chunks.length).toBeGreaterThan(2);
        const last = chunks.at(-1);
        expect(last?.content).toContain("plan199");
        expect(last?.content).toContain("| Product | Fee |");
        expect(last?.headingPath).toBe("Fees");
        expect(last?.firstPage).toBeNull();
        yield* Schema.decodeEffect(AssetIndexedTextSchema)({
          content,
          contentByteSize: new TextEncoder().encode(content).byteLength,
          truncated: false,
          chunks,
        });
      }).pipe(Effect.provide(XbergProcessing.layerWith({ concurrency: 1 }))),
  );

  it("rejects processing limits that could stall or silently break extraction", () => {
    for (const concurrency of [0, -1, 1.5, Infinity, NaN]) {
      expect(
        Schema.is(AssetProcessingLimitsSchema)({
          ...defaultAssetProcessingOptions,
          concurrency,
        }),
      ).toBe(false);
    }
    for (const maxOutputBytes of [0, -1, Infinity, NaN]) {
      expect(
        Schema.is(AssetProcessingLimitsSchema)({
          ...defaultAssetProcessingOptions,
          maxOutputBytes,
        }),
      ).toBe(false);
    }
  });
});
