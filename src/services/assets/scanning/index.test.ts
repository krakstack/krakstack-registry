import { describe, expect, it } from "@effect/vitest";
import { Effect, Stream } from "effect";
import { AssetScanner, AssetScanError, combineAssetScanners } from "./index.js";

const input = { bytes: Uint8Array.of(1) };
const clean = AssetScanner.of({
  scan: () => Effect.succeed({ _tag: "Clean" }),
});
const unscannable = AssetScanner.of({
  scan: () => Effect.succeed({ _tag: "Unscannable" }),
});
const offline = new AssetScanError({ message: "Scanner unavailable" });
const unavailable = AssetScanner.of({ scan: () => Effect.fail(offline) });

describe("Asset scanner composition", () => {
  it.effect("requires every clean verdict to cover the entire stream", () =>
    Effect.gen(function* () {
      const early = AssetScanner.of({
        ...clean,
        scanStream: () => Effect.succeed({ _tag: "Clean" }),
      });
      const full = AssetScanner.of({
        ...clean,
        scanStream: ({ stream }) =>
          Stream.runDrain(stream).pipe(Effect.as({ _tag: "Clean" as const })),
      });
      const input = { byteSize: 1, stream: Stream.succeed(Uint8Array.of(1)) };
      const all = combineAssetScanners([full, full]);
      const partial = combineAssetScanners([full, early]);
      expect(combineAssetScanners([full, clean]).scanStream).toBeUndefined();
      if (!all.scanStream || !partial.scanStream)
        return yield* Effect.die("Streaming capability lost");
      expect(yield* all.scanStream(input)).toEqual({ _tag: "Clean" });
      expect(yield* Effect.flip(partial.scanStream(input))).toMatchObject({
        _tag: "AssetScanError",
      });
    }),
  );
  it.effect("fails closed when a scanner returns an invalid verdict", () =>
    Effect.gen(function* () {
      const invalid = AssetScanner.of({
        // @ts-expect-error Simulate an adapter that violates the runtime contract.
        scan: () => Effect.succeed({ _tag: "Unknown" }),
      });
      const error = yield* Effect.flip(
        combineAssetScanners([invalid, clean]).scan(input),
      );
      expect(error.message).toBe("Scanner returned an invalid verdict");
    }),
  );

  it.effect(
    "isolates each scanner from the verified bytes and from other scanners",
    () =>
      Effect.gen(function* () {
        const original = Uint8Array.of(1, 2);
        const mutating = AssetScanner.of({
          scan: ({ bytes }) =>
            Effect.sync(() => {
              bytes.fill(0);
              return { _tag: "Clean" };
            }),
        });
        const checking = AssetScanner.of({
          scan: ({ bytes }) =>
            Effect.sync(() => {
              expect(bytes).toEqual(Uint8Array.of(1, 2));
              return { _tag: "Clean" };
            }),
        });
        yield* combineAssetScanners([mutating, checking]).scan({
          bytes: original,
        });
        expect(original).toEqual(Uint8Array.of(1, 2));
      }),
  );

  it.effect("requires every scanner to return clean", () =>
    Effect.gen(function* () {
      expect(yield* combineAssetScanners([clean, clean]).scan(input)).toEqual({
        _tag: "Clean",
      });
      expect(
        yield* combineAssetScanners([unscannable, clean]).scan(input),
      ).toEqual({ _tag: "Unscannable" });
      expect(
        yield* Effect.flip(
          combineAssetScanners([unavailable, clean]).scan(input),
        ),
      ).toBe(offline);
    }),
  );

  it.effect(
    "rejects a detection even after an outage and skips subsequent scans",
    () =>
      Effect.gen(function* () {
        const detected = AssetScanner.of({
          scan: () => Effect.succeed({ _tag: "Detected" }),
        });
        const shouldNotRun = AssetScanner.of({
          scan: () => Effect.die("A detected upload must not be scanned again"),
        });
        expect(
          yield* combineAssetScanners([
            unavailable,
            unscannable,
            detected,
            shouldNotRun,
          ]).scan(input),
        ).toEqual({ _tag: "Detected" });
      }),
  );
});
