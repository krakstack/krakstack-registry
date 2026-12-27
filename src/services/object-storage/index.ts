import { Context, Effect, Layer, Stream } from "effect";
import { ObjectStorageError } from "./schema.js";
export { ObjectStorageError };

export interface ObjectBucket<E = never, R = never> {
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

type Operation<A> = Effect.Effect<A, ObjectStorageError>;
export interface ObjectStore {
  get(
    key: string,
  ): Operation<Stream.Stream<Uint8Array, ObjectStorageError> | null>;
  put(key: string, bytes: Uint8Array, contentType?: string): Operation<void>;
  exists(key: string): Operation<boolean>;
  remove(key: string): Operation<void>;
}
export const storageFailure = (cause: unknown) =>
  new ObjectStorageError({ message: "Bucket operation failed", cause });

export const bindBucket = Effect.fn("ObjectStorage.bind")(function* <E, R>(
  bucket: ObjectBucket<E, R>,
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
  } satisfies ObjectStore;
});

export class ObjectStorage extends Context.Service<
  ObjectStorage,
  ObjectStore
>()("krakstack/ObjectStorage") {
  static readonly layerBucket = <E, R>(bucket: ObjectBucket<E, R>) =>
    Layer.effect(this, bindBucket(bucket));
  /** Acquire a host binding once per layer, retaining its scope and services. */
  static readonly layerBinding = <E, R, E2, R2>(
    acquire: Effect.Effect<ObjectBucket<E, R>, E2, R2>,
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
