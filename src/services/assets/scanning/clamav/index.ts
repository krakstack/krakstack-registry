import { Effect, Layer, Stream } from "effect";
import { ClamAV, ClamAVError } from "../../../clamav/index.js";
import { AssetScanner, AssetScanError } from "../index.js";

export const ClamAVAssetScanner = Layer.effect(
  AssetScanner,
  Effect.gen(function* () {
    const clamav = yield* ClamAV;
    const { scanStream } = clamav;
    const mapError = (error: ClamAVError) =>
      new AssetScanError({ message: `ClamAV scan failed: ${error.reason}` });
    return AssetScanner.of({
      scan: (input) => clamav.scan(input).pipe(Effect.mapError(mapError)),
      ...(clamav.maxScanBytes ? { maxScanBytes: clamav.maxScanBytes } : {}),
      ...(scanStream
        ? {
            scanStream: ({ stream, byteSize }) =>
              scanStream({
                byteSize,
                stream: stream.pipe(
                  Stream.mapError(
                    () => new ClamAVError({ reason: "ScanFailed" }),
                  ),
                ),
              }).pipe(Effect.mapError(mapError)),
          }
        : {}),
    });
  }),
);
