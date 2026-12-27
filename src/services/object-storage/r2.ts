import { Effect, Layer, Schema, Stream } from "effect";
import { ObjectStorage, type ObjectStore } from "./index.js";
import { ObjectStorageError } from "./schema.js";
import { makeTransferBinding } from "./transfers.js";

// Keep the host's stream type for PUT. Worker streams have extra reader
// methods and must reach the bucket unchanged to preserve their known length.
export interface R2Bucket<Body = ReadableStream<Uint8Array>> {
  get(key: string): Promise<{ readonly body: Body } | null>;
  head(key: string): Promise<object | null>;
  put(
    key: string,
    value: Uint8Array | NoInfer<Body>,
    options: {
      httpMetadata: { contentType: string };
      sha256?: string;
      onlyIf?: { etagDoesNotMatch: string };
    },
  ): Promise<unknown>;
  delete(key: string): Promise<void>;
}

export interface R2Options<Body = ReadableStream<Uint8Array>> {
  readonly bucket: R2Bucket<Body>;
  readonly transferPath: string;
  readonly bucketId: string;
}

const failure = (cause: unknown) =>
  new ObjectStorageError({ message: "R2 operation failed", cause });
const r2 = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: failure });
const stream = Schema.decodeUnknownEffect(
  Schema.instanceOf(ReadableStream<Uint8Array>),
);

const makeStore = <Body>(bucket: R2Bucket<Body>): ObjectStore => ({
  get: (key) =>
    r2(() => bucket.get(key)).pipe(
      Effect.flatMap((object) =>
        object
          ? stream(object.body).pipe(
              Effect.mapError(failure),
              Effect.map((body) =>
                Stream.fromReadableStream({
                  evaluate: () => body,
                  onError: failure,
                }),
              ),
            )
          : Effect.succeed(null),
      ),
    ),
  exists: (key) =>
    r2(() => bucket.head(key)).pipe(Effect.map((value) => value !== null)),
  remove: (key) => r2(() => bucket.delete(key)),
  put: (key, bytes, contentType = "application/octet-stream") =>
    r2(() => bucket.put(key, bytes, { httpMetadata: { contentType } })).pipe(
      Effect.asVoid,
    ),
});

export const layerR2 = <Body>(bucket: R2Bucket<Body>) =>
  Layer.succeed(ObjectStorage, makeStore(bucket));

export const makeR2Binding = <Body>({
  bucket,
  transferPath,
  bucketId,
  table,
}: R2Options<Body> & { readonly table: string }) =>
  makeTransferBinding<Body>({
    transferPath,
    bucketId,
    table,
    bucket: {
      ...makeStore(bucket),
      upload: ({ objectKey, mimeType, checksum }, body) =>
        r2(() =>
          bucket.put(objectKey, body, {
            httpMetadata: { contentType: mimeType },
            sha256: checksum,
            onlyIf: { etagDoesNotMatch: "*" },
          }),
        ).pipe(Effect.map((stored) => (stored === null ? 412 : 204))),
    },
  });
