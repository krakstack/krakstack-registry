import { Effect, Stream } from "effect";
import { Digest } from "effect/crypto";
import { AssetScanError } from "./scanning/schema.js";
import type { AssetStorageError } from "./api.schema.js";

// A fresh GET and hash buffer per subscription isolate sequential scanners.
// S3's response chunks may straddle any number of multipart boundaries.
export const verifiedMultipart = (
  read: Effect.Effect<
    Stream.Stream<Uint8Array, AssetStorageError>,
    AssetStorageError
  >,
  size: number,
  partSize: number,
  checksums: readonly string[],
) => {
  let invalid = false;
  const mismatch = () => {
    invalid = true;
    return new AssetScanError({
      message: "Multipart content does not match the declared checksums",
    });
  };
  const stream = Stream.suspend(() => {
    let received = 0;
    let offset = 0;
    let index = 0;
    const buffer = new Uint8Array(partSize);
    return Stream.unwrap(read).pipe(
      Stream.mapError(
        () =>
          new AssetScanError({ message: "Failed to read multipart upload" }),
      ),
      Stream.tap(
        Effect.fnUntraced(function* (chunk: Uint8Array) {
          if (received + chunk.length > size) return yield* mismatch();
          for (let i = 0; i < chunk.length;) {
            const n = Math.min(partSize - offset, chunk.length - i);
            buffer.set(chunk.subarray(i, i + n), offset);
            i += n;
            offset += n;
            received += n;
            if (offset === partSize || received === size) {
              const hash = yield* Digest.Digest.use((d) =>
                d.digestHex(Digest.sha256, buffer.subarray(0, offset)),
              ).pipe(Effect.provide(Digest.layerWebCrypto));
              if (hash !== checksums[index++]) return yield* mismatch();
              offset = 0;
            }
          }
        }),
      ),
      Stream.concat(
        Stream.fromEffectDrain(
          Effect.suspend(() =>
            received === size && index === checksums.length
              ? Effect.void
              : Effect.fail(mismatch()),
          ),
        ),
      ),
    );
  });
  return { stream, isInvalid: () => invalid };
};
