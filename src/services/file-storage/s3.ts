import { HttpClient, HttpClientResponse } from "effect/http";
import { Config, Context, Effect, Layer, Option, Schema, Stream } from "effect";
import {
  FileStorage,
  FileStorageError,
  storageFailure,
  storageOperations,
} from "./index.js";
import { S3Credentials, S3Endpoint } from "./s3-context.js";
export { S3Credentials, S3Endpoint };

// Catch imports directly so bundlers recognize the optional peer.
const loadS3 = Effect.promise(async () => {
  try {
    const S3 = await import("@distilled.cloud/s3");
    const { Region } = await import("@distilled.cloud/s3/Region");
    const { presignS3Url } = await import("@distilled.cloud/s3/Presign");
    return Effect.succeed({ S3, Region, presignS3Url });
  } catch (cause) {
    return Effect.fail(
      new FileStorageError({
        message: "Unable to load the optional @distilled.cloud/s3 peer",
        cause,
      }),
    );
  }
}).pipe(Effect.flatten);
export interface S3Options {
  readonly bucket?: string;
}

const makeStore = (options: S3Options) =>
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
    const store: FileStorage["Service"] = {
      get: Effect.fn("FileStorage.S3.get")(function* (key: string) {
        // The SDK can lose the status when a 404 has no readable body.
        // Keep it local to this request, including the last retry response.
        let empty404 = false;
        return yield* S3.getObject(object(key)).pipe(
          Effect.updateService(
            HttpClient.HttpClient,
            HttpClient.tap((response) =>
              Effect.sync(() => {
                empty404 =
                  response.status === 404 &&
                  (response.headers["content-length"] === "0" ||
                    Option.exists(
                      HttpClientResponse.toWeb(response),
                      (web) => web.body === null,
                    ));
              }),
            ),
          ),
          s3,
          Effect.map(({ Body }) =>
            (Body ?? Stream.empty).pipe(Stream.mapError(storageFailure)),
          ),
          Effect.catchTags({
            NoSuchKey: () => Effect.succeed(null),
            UnknownAwsError: (error) =>
              error.status === 404 && error.code === "NotFound"
                ? Effect.succeed(null)
                : Effect.fail(error),
            ParseError: (error) =>
              empty404 ? Effect.succeed(null) : Effect.fail(error),
          }),
          Effect.mapError(storageFailure),
        );
      }),
      remove: (key) =>
        S3.deleteObject(object(key)).pipe(
          s3,
          Effect.asVoid,
          Effect.mapError(storageFailure),
        ),
      exists: (key: string) =>
        S3.headObject(object(key)).pipe(
          s3,
          Effect.as(true),
          Effect.catchTag("NotFound", () => Effect.succeed(false)),
          Effect.mapError(storageFailure),
        ),
      put: (key, bytes, contentType = "application/octet-stream") =>
        S3.putObject({
          ...object(key),
          Body: bytes,
          ContentLength: bytes.byteLength,
          ContentType: contentType,
        }).pipe(s3, Effect.asVoid, Effect.mapError(storageFailure)),
    };
    return {
      store,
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
        }).pipe(s3, Effect.mapError(storageFailure)),
    };
  });

export const makeS3Storage = (options: S3Options = {}) =>
  makeStore(options).pipe(
    Effect.map(({ store, url }) => ({ ...storageOperations(store), url })),
  );

export const layerS3 = (options: S3Options = {}) =>
  Layer.effect(
    FileStorage,
    makeStore(options).pipe(Effect.map(({ store }) => store)),
  );
