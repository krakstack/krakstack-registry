import { expect, it } from "@effect/vitest";
import { Effect, Stream } from "effect";
import { Digest } from "effect/crypto";
import { verifiedMultipart } from "./multipart.js";

it.effect(
  "checks each multipart digest across arbitrary S3 chunks and rejects truncation or extra data",
  () =>
    Effect.gen(function* () {
      const bytes = Uint8Array.of(1, 2, 3, 4, 5, 6, 7);
      const digest = yield* Digest.Digest;
      const checksums = yield* Effect.forEach([0, 3, 6], (i) =>
        digest.digestHex(Digest.sha256, bytes.subarray(i, i + 3)),
      );
      const verify = (body: Uint8Array) =>
        verifiedMultipart(
          Effect.succeed(Stream.make(body.subarray(0, 1), body.subarray(1))),
          7,
          3,
          checksums,
        );
      const valid = verify(bytes);
      yield* Stream.runDrain(valid.stream);
      expect(valid.isInvalid()).toBe(false);
      for (const invalid of [
        bytes.subarray(0, 6),
        Uint8Array.of(...bytes, 8),
        Uint8Array.of(1, 2, 3, 4, 5, 0, 7),
      ]) {
        const file = verify(invalid);
        expect(yield* Effect.flip(Stream.runDrain(file.stream))).toMatchObject({
          _tag: "AssetScanError",
        });
        expect(file.isInvalid()).toBe(true);
      }
    }).pipe(Effect.provide(Digest.layerWebCrypto)),
);
