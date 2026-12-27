import { expect, it } from "@effect/vitest";
import { FileStorage } from "@krak-stack/registry/file-storage";
import { Effect, FileSystem, Layer, Path, Stream } from "effect";
import { host } from "../test-host";

const platform = await (
  {
    bun: async () => {
      const { BunFileSystem, BunPath } = await import("@effect/platform-bun");
      return Layer.merge(BunFileSystem.layer, BunPath.layer);
    },
    node: async () => {
      const { NodeFileSystem, NodePath } =
        await import("@effect/platform-node");
      return Layer.merge(NodeFileSystem.layer, NodePath.layer);
    },
  } satisfies Record<
    typeof host,
    () => Promise<Layer.Layer<FileSystem.FileSystem | Path.Path>>
  >
)[host]();

it.effect(`persists opaque keys and isolates filesystem roots on ${host}`, () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped();
    const directory = path.join(root, "files");
    const open = (dir: string) =>
      FileStorage.pipe(
        Effect.provide(FileStorage.layerFileSystem({ directory: dir })),
      );
    const files = yield* open(directory);
    const key = "../private";
    expect(yield* files.get(key)).toBeNull();
    yield* files.put(key, Uint8Array.of(1));
    yield* files.put(key, Uint8Array.of(2, 3));
    expect(yield* fs.exists(path.join(root, "private"))).toBe(false);
    const reopened = yield* open(directory);
    const body = yield* reopened.get(key);
    if (!body) return yield* Effect.die("Expected a persisted file");
    expect(yield* Stream.mkUint8Array(body)).toEqual(Uint8Array.of(2, 3));
    const isolated = yield* open(path.join(root, "other"));
    expect(yield* isolated.exists(key)).toBe(false);
    yield* files.put("a", Uint8Array.of(1));
    yield* files.put("a/b", Uint8Array.of(2));
    expect(yield* files.exists("a")).toBe(true);
    expect(yield* files.exists("a/b")).toBe(true);
    yield* files.remove(key);
    yield* files.remove(key);
    expect(yield* reopened.exists(key)).toBe(false);
  }).pipe(Effect.provide(platform)),
);

it.effect(`rejects symbolic links on ${host}`, () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped();
    const directory = path.join(root, "files");
    const files = yield* FileStorage.pipe(
      Effect.provide(FileStorage.layerFileSystem({ directory })),
    );
    yield* files.put("report", Uint8Array.of(1));
    const pending = yield* files.get("report");
    if (!pending) return yield* Effect.die("Expected a stored file");
    const entries = yield* fs.readDirectory(directory);
    expect(entries).toHaveLength(1);
    const file = path.join(directory, entries[0]!);
    const outside = path.join(root, "outside");
    yield* fs.writeFileString(outside, "private");
    yield* fs.remove(file);
    yield* fs.symlink(outside, file);
    expect(yield* Effect.flip(Stream.mkUint8Array(pending))).toMatchObject({
      _tag: "FileStorageError",
    });
    expect(yield* Effect.flip(files.get("report"))).toMatchObject({
      _tag: "FileStorageError",
    });
    yield* files.put("report", Uint8Array.of(2));
    expect(yield* fs.readFileString(outside)).toBe("private");
    const linked = path.join(root, "linked");
    yield* fs.symlink(directory, linked);
    expect(
      yield* Effect.flip(
        FileStorage.pipe(
          Effect.provide(FileStorage.layerFileSystem({ directory: linked })),
        ),
      ),
    ).toMatchObject({ _tag: "FileStorageError" });
  }).pipe(Effect.provide(platform)),
);
