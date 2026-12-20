import { Effect, Layer } from "effect";
import { ClamAV } from "../../../clamav/index.js";
import { AssetScanner, AssetScanError } from "../index.js";

export const ClamAVAssetScanner = Layer.effect(
  AssetScanner,
  Effect.gen(function* () {
    const clamav = yield* ClamAV;
    return AssetScanner.of({
      scan: (input) =>
        clamav
          .scan(input)
          .pipe(
            Effect.mapError(
              (error) =>
                new AssetScanError({
                  message: `ClamAV scan failed: ${error.reason}`,
                }),
            ),
          ),
    });
  }),
);
