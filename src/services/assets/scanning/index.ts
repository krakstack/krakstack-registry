import { Context, Effect, Schema, Stream } from "effect";
import { AssetScanError, AssetScanVerdict } from "./schema.js";

export { AssetScanError, AssetScanVerdict } from "./schema.js";

export type ScanStream = {
  readonly stream: Stream.Stream<Uint8Array, AssetScanError>;
  readonly byteSize: number;
};

/** Inspect a copy of the bytes or one complete, replayable stream. */
export class AssetScanner extends Context.Service<
  AssetScanner,
  {
    readonly scan: (input: {
      readonly bytes: Uint8Array;
    }) => Effect.Effect<typeof AssetScanVerdict.Type, AssetScanError>;
    readonly scanStream?: (
      input: ScanStream,
    ) => Effect.Effect<typeof AssetScanVerdict.Type, AssetScanError>;
    readonly maxScanBytes?: number;
  }
>()("@krak-stack/registry/Assets/Scanner") {}

const decodeVerdict = Schema.decodeUnknownEffect(AssetScanVerdict);

export const combineAssetScanners = (
  scanners: readonly [AssetScanner["Service"], ...AssetScanner["Service"][]],
): AssetScanner["Service"] => {
  const run = Effect.fn("AssetScanner.scanAll")(function* (
    invoke: (
      scanner: AssetScanner["Service"],
    ) => ReturnType<AssetScanner["Service"]["scan"]>,
  ) {
    let failure: AssetScanError | undefined;
    let unscannable = false;
    for (const scanner of scanners) {
      const result = yield* invoke(scanner).pipe(
        Effect.flatMap((verdict) =>
          decodeVerdict(verdict).pipe(
            Effect.mapError(
              () =>
                new AssetScanError({
                  message: "Scanner returned an invalid verdict",
                }),
            ),
          ),
        ),
        Effect.result,
      );
      if (result._tag === "Failure") {
        failure ??= result.failure;
        continue;
      }
      if (result.success._tag === "Detected") return result.success;
      if (result.success._tag === "Unscannable") unscannable = true;
    }
    if (failure) return yield* failure;
    return { _tag: unscannable ? "Unscannable" : "Clean" } as const;
  });
  const scan: AssetScanner["Service"]["scan"] = ({ bytes }) =>
    run((s) => s.scan({ bytes: new Uint8Array(bytes) }));
  if (scanners.some((s) => !s.scanStream)) return { scan };
  return {
    scan,
    scanStream: ({ stream, byteSize }) =>
      run((scanner) =>
        Effect.gen(function* () {
          if (!scanner.scanStream)
            return yield* new AssetScanError({
              message: "Streaming scanner unavailable",
            });
          let complete = false;
          const checked = stream.pipe(
            Stream.concat(
              Stream.fromEffectDrain(
                Effect.sync(() => {
                  complete = true;
                }),
              ),
            ),
          );
          const verdict = yield* scanner.scanStream({
            stream: checked,
            byteSize,
          });
          if (verdict._tag === "Clean" && !complete)
            return yield* new AssetScanError({
              message:
                "Scanner returned clean before consuming the complete file",
            });
          return verdict;
        }),
      ),
  };
};
