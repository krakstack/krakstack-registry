import { Context, Effect, Schema } from "effect";
import { AssetScanError, AssetScanVerdict } from "./schema.js";

export { AssetScanError, AssetScanVerdict } from "./schema.js";

/** Inspect a copy of the verified upload bytes. */
export class AssetScanner extends Context.Service<
  AssetScanner,
  {
    readonly scan: (input: {
      readonly bytes: Uint8Array;
    }) => Effect.Effect<typeof AssetScanVerdict.Type, AssetScanError>;
  }
>()("@krak-stack/registry/Assets/Scanner") {}

const decodeVerdict = Schema.decodeUnknownEffect(AssetScanVerdict);

export const combineAssetScanners = (
  scanners: readonly [AssetScanner["Service"], ...AssetScanner["Service"][]],
): AssetScanner["Service"] => ({
  scan: Effect.fn("AssetScanner.scanAll")(function* (input) {
    let failure: AssetScanError | undefined;
    let unscannable = false;
    for (const scanner of scanners) {
      const result = yield* scanner
        .scan({ bytes: new Uint8Array(input.bytes) })
        .pipe(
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
    if (failure) return yield* Effect.fail(failure);
    return { _tag: unscannable ? "Unscannable" : "Clean" };
  }),
});
