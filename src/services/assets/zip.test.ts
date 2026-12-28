import { expect, it } from "@effect/vitest";
import { Zip } from "effect/encoding";
import { Effect, Stream } from "effect";
import { AssetScanError } from "./scanning/index.js";
import { scanZipFolder, unpackZip } from "./zip.js";
import { unpack } from "./archive.js";

const archive = (...names: string[]) =>
  Stream.fromIterable(names.map((name) => Zip.file(name, "content"))).pipe(
    Stream.pipeThroughChannel(Zip.encode()),
    Stream.mkUint8Array,
  );

it.effect(
  "enforces entry and expanded byte limits and requires a central directory",
  () =>
    Effect.gen(function* () {
      const bytes = yield* archive("a.txt", "b.txt");
      expect((yield* Effect.flip(unpack(bytes, { limit: 13 })))._tag).toBe(
        "InvalidArchive",
      );
      expect((yield* Effect.flip(unpack(bytes, { fileLimit: 1 })))._tag).toBe(
        "InvalidArchive",
      );
      expect(
        (yield* Effect.flip(unpack(bytes.subarray(0, bytes.length - 1))))._tag,
      ).toBe("InvalidArchive");
    }),
);

it.effect(
  "rejects malformed archives, traversal and conflicting file paths",
  () =>
    Effect.gen(function* () {
      for (const bytes of [
        new Uint8Array([1, 2, 3]),
        yield* archive("../outside.png"),
        (yield* archive("dir/file.png")).map((byte) =>
          byte === 47 ? 92 : byte,
        ),
        yield* archive("a", "a/file"),
        yield* archive("a/file", "a"),
        yield* archive("é.txt", "e\u0301.txt"),
      ]) {
        expect((yield* Effect.flip(unpackZip(bytes)))._tag).toBe(
          "AssetUploadInvalid",
        );
      }
    }),
);

it.effect(
  "fails closed on scanner errors, unscannable content and oversized files",
  () =>
    Effect.gen(function* () {
      const bytes = yield* archive("unit/index.html");
      const failure = new AssetScanError({ message: "offline" });
      expect(
        yield* Effect.flip(
          scanZipFolder(bytes, { scan: () => Effect.fail(failure) }, 100),
        ),
      ).toBe(failure);
      expect(
        (yield* scanZipFolder(
          bytes,
          { scan: () => Effect.succeed({ _tag: "Unscannable" }) },
          100,
        )).status,
      ).toBe("unscannable");
      expect(
        (yield* scanZipFolder(
          bytes,
          { scan: () => Effect.die("too large") },
          1,
        )).status,
      ).toBe("invalid");
    }),
);
