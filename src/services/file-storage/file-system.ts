import {
  Cause,
  Effect,
  FileSystem,
  Option,
  Path,
  Schema,
  Stream,
} from "effect";
import { Digest } from "effect/crypto";
import type { FileStorage } from "./index.js";
import { FileStorageError } from "./schema.js";

const failure = (cause: unknown) =>
  new FileStorageError({ message: "Filesystem operation failed", cause });

export const makeFileSystem = Effect.fn("FileStorage.fileSystem")(function* ({
  directory,
}: {
  readonly directory: string;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const digest = yield* Digest.Digest.pipe(
    Effect.provide(Digest.layerWebCrypto),
  );
  const root = path.resolve(
    yield* Schema.decodeEffect(Schema.NonEmptyString)(directory).pipe(
      Effect.mapError(failure),
    ),
  );
  yield* fs
    .makeDirectory(root, { recursive: true, mode: 0o700 })
    .pipe(Effect.mapError(failure));
  if (
    (yield* fs.lstat(root).pipe(Effect.mapError(failure))).type !== "Directory"
  )
    return yield* new FileStorageError({
      message: "Storage requires a private directory, not a symbolic link",
    });

  // Keys are opaque. Flat filenames preserve case and allow both "a" and
  // "a/b" without interpreting user input as a filesystem path.
  const filename = (key: string) =>
    digest
      .digestHex(Digest.sha256, new TextEncoder().encode(key))
      .pipe(Effect.map((name) => path.join(root, name)));
  const exists = Effect.fnUntraced(function* (file: string) {
    const info = yield* fs.lstat(file).pipe(
      Effect.catchIf(
        (error) => error.reason._tag === "NotFound",
        () => Effect.succeed(null),
      ),
      Effect.mapError(failure),
    );
    if (info && info.type !== "File")
      return yield* new FileStorageError({
        message: "Expected a regular file",
      });
    return info !== null;
  });
  return {
    exists: (key) => filename(key).pipe(Effect.flatMap(exists)),
    get: Effect.fnUntraced(function* (key: string) {
      const file = yield* filename(key);
      if (!(yield* exists(file))) return null;
      // Streams open lazily: a link could replace the entry after get().
      return Stream.unwrap(
        Effect.gen(function* () {
          const handle = yield* fs.open(file, { flag: "r", noFollow: true });
          return Stream.fromEffectRepeat(
            handle
              .readAlloc(64 * 1024)
              .pipe(
                Effect.flatMap(
                  Option.match({
                    onNone: () => Cause.done(),
                    onSome: Effect.succeed,
                  }),
                ),
              ),
          );
        }),
      ).pipe(Stream.mapError(failure));
    }),
    put: (key, bytes) =>
      Effect.scoped(
        Effect.gen(function* () {
          const file = yield* filename(key);
          // Rename on the same volume so readers never see a partial write.
          const staging = yield* fs.makeTempDirectoryScoped({
            directory: root,
          });
          const temp = path.join(staging, "upload");
          yield* fs.writeFile(temp, bytes, { mode: 0o600, flag: "wx" });
          yield* fs.rename(temp, file);
        }),
      ).pipe(Effect.mapError(failure)),
    remove: (key) =>
      filename(key).pipe(
        Effect.flatMap((file) => fs.remove(file, { force: true })),
        Effect.mapError(failure),
      ),
  } satisfies FileStorage["Service"];
});
