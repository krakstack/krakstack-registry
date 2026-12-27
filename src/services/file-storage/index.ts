import { Context, Effect, Layer, Stream } from "effect";
import { FileStorageError } from "./schema.js";
import { makeFileSystem } from "./file-system.js";
export { FileStorageError };

export interface BucketBinding<E = never, R = never> {
  get(
    key: string,
  ): Effect.Effect<
    { readonly body: Stream.Stream<Uint8Array, E> } | null,
    E,
    R
  >;
  head(key: string): Effect.Effect<object | null, E, R>;
  put(key: string, bytes: Uint8Array): Effect.Effect<unknown, E, R>;
  delete(key: string): Effect.Effect<unknown, E, R>;
}

type Operation<A> = Effect.Effect<A, FileStorageError>;
export interface FileStore {
  get(
    key: string,
  ): Operation<Stream.Stream<Uint8Array, FileStorageError> | null>;
  put(key: string, bytes: Uint8Array, contentType?: string): Operation<void>;
  exists(key: string): Operation<boolean>;
  remove(key: string): Operation<void>;
}
export const storageFailure = (cause: unknown) =>
  new FileStorageError({ message: "File storage operation failed", cause });

/** Server operations for consumers that require an existing object on read. */
export const storageOperations = (store: FileStorage["Service"]) => ({
  read: Effect.fn("FileStorage.read")(function* (key: string) {
    const body = yield* store.get(key);
    if (!body)
      return yield* new FileStorageError({ message: "File not found" });
    return body;
  }),
  exists: (key: string) => store.exists(key),
  remove: (key: string) => store.remove(key),
  write: (key: string, bytes: Uint8Array, contentType: string) =>
    store.put(key, bytes, contentType),
});

export const bindBucket = Effect.fn("FileStorage.bind")(function* <E, R>(
  bucket: BucketBinding<E, R>,
) {
  const context = yield* Effect.context<R>();
  const run = <A>(operation: Effect.Effect<A, E, R>) =>
    operation.pipe(
      Effect.provideContext(context),
      Effect.mapError(storageFailure),
    );
  return {
    get: (key) =>
      run(bucket.get(key)).pipe(
        Effect.map((object) =>
          object ? object.body.pipe(Stream.mapError(storageFailure)) : null,
        ),
      ),
    exists: (key) =>
      run(bucket.head(key)).pipe(Effect.map((object) => object !== null)),
    put: (key, bytes) => run(bucket.put(key, bytes)).pipe(Effect.asVoid),
    remove: (key) => run(bucket.delete(key)).pipe(Effect.asVoid),
  } satisfies FileStore;
});

export class FileStorage extends Context.Service<FileStorage, FileStore>()(
  "krakstack/FileStorage",
) {
  static readonly layerFileSystem = (options: { readonly directory: string }) =>
    Layer.effect(this, makeFileSystem(options));
  static readonly layerBucket = <E, R>(bucket: BucketBinding<E, R>) =>
    Layer.effect(this, bindBucket(bucket));
  /** Acquire a host binding once per layer, retaining its scope and services. */
  static readonly layerBinding = <E, R, E2, R2>(
    acquire: Effect.Effect<BucketBinding<E, R>, E2, R2>,
  ) => Layer.effect(this, Effect.flatMap(acquire, bindBucket));
  static readonly layerMemory = Layer.sync(this, () => {
    const objects = new Map<string, Uint8Array>();
    return {
      get: (key) =>
        Effect.sync(() => {
          const bytes = objects.get(key);
          return bytes ? Stream.succeed(bytes.slice()) : null;
        }),
      put: (key, bytes) =>
        Effect.sync(() => {
          objects.set(key, bytes.slice());
        }),
      exists: (key) => Effect.sync(() => objects.has(key)),
      remove: (key) =>
        Effect.sync(() => {
          objects.delete(key);
        }),
    };
  });
}
