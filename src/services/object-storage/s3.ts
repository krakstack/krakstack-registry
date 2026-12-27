import { HttpClient } from "effect/http";
import { Config, Context, Effect, Layer, Schema, Stream } from "effect";
import { ObjectStorage, ObjectStorageError, storageFailure } from "./index.js";
import { S3Credentials, S3Endpoint } from "./s3-context.js";
export { S3Credentials, S3Endpoint };

const loadS3 = Effect.tryPromise({
  try: async () => {
    // Directly catch import failures so bundlers recognize optional peers.
    try {
      const S3 = await import("@distilled.cloud/s3");
      const { Region } = await import("@distilled.cloud/s3/Region");
      const { presignS3Url } = await import("@distilled.cloud/s3/Presign");
      return { S3, Region, presignS3Url };
    } catch (cause) {
      throw storageFailure(cause);
    }
  },
  catch: (cause) =>
    new ObjectStorageError({
      message: "Unable to load the optional @distilled.cloud/s3 peer",
      cause,
    }),
});
export interface S3Options {
  readonly bucket?: string;
}

export const makeS3Storage = (options: S3Options = {}) =>
  Effect.gen(function* () {
    const { S3, Region, presignS3Url } = yield* loadS3;
    const bucket = yield* options.bucket === undefined
      ? Config.NonEmptyString("S3_BUCKET")
      : Schema.decodeEffect(Schema.NonEmptyString)(options.bucket);
    const s3Context = yield* Effect.context<
      S3Credentials | HttpClient.HttpClient
    >();
    const region = Context.getOrUndefined(s3Context, Region);
    const s3 = Effect.provideContext(
      s3Context.pipe(
        Context.pick(S3Credentials, S3Endpoint, HttpClient.HttpClient),
        // Some providers expose the signing region only on resolved credentials.
        Context.add(
          Region,
          region ??
            Context.get(s3Context, S3Credentials).pipe(
              Effect.map(({ region }) => region),
            ),
        ),
      ),
    );
    const object = (key: string) => ({ Bucket: bucket, Key: key });
    return {
      read: (key: string) =>
        S3.getObject(object(key)).pipe(
          s3,
          Effect.map(({ Body }) => Body ?? Stream.empty),
        ),
      remove: (key: string) => S3.deleteObject(object(key)).pipe(s3),
      exists: (key: string) =>
        S3.headObject(object(key)).pipe(
          s3,
          Effect.as(true),
          Effect.catchTag("NotFound", () => Effect.succeed(false)),
        ),
      write: (key: string, bytes: Uint8Array, contentType: string) =>
        S3.putObject({
          ...object(key),
          Body: bytes,
          ContentLength: bytes.byteLength,
          ContentType: contentType,
        }).pipe(s3),
      url: (
        _token: string,
        method: "GET" | "PUT",
        transfer: { objectKey: string; mimeType: string },
      ) =>
        presignS3Url({
          bucket,
          key: transfer.objectKey,
          method,
          expiresIn: 900,
          ...(method === "PUT" ? { contentType: transfer.mimeType } : {}),
        }).pipe(s3),
    };
  });

export const layerS3 = (options: S3Options = {}) =>
  Layer.effect(
    ObjectStorage,
    makeS3Storage(options).pipe(
      Effect.map((store) => ({
        get: (key: string) =>
          store.read(key).pipe(
            Effect.map((body) => body.pipe(Stream.mapError(storageFailure))),
            Effect.catchTag("NoSuchKey", () => Effect.succeed(null)),
            Effect.mapError(storageFailure),
          ),
        put: (
          key: string,
          bytes: Uint8Array,
          type = "application/octet-stream",
        ) =>
          store
            .write(key, bytes, type)
            .pipe(Effect.asVoid, Effect.mapError(storageFailure)),
        exists: (key: string) =>
          store.exists(key).pipe(Effect.mapError(storageFailure)),
        remove: (key: string) =>
          store
            .remove(key)
            .pipe(Effect.asVoid, Effect.mapError(storageFailure)),
      })),
    ),
  );
