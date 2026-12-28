import * as S3 from "@distilled.cloud/s3";
import { Credentials } from "@distilled.cloud/s3/Credentials";
import { Endpoint } from "@distilled.cloud/s3/Endpoint";
import { Region } from "@distilled.cloud/s3/Region";
import { presignRequest, presignS3Url } from "@distilled.cloud/s3/Presign";
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http";
import {
  Config,
  Context,
  Effect,
  Layer,
  Option,
  Redacted,
  Schema,
  Stream,
} from "effect";
import { FileStorageError, FilePartsInvalid, S3Config } from "./schema.js";
import { FileStorage, type FileRange, type FileStore } from "./index.js";

export { S3Config, Credentials as S3Credentials, Endpoint as S3Endpoint };

const layerWithCredentials = (options: { readonly bucket?: string } = {}) =>
  Layer.effect(FileStorage, makeS3Storage(options));

export const S3FileStorage = {
  layerWithCredentials,
  layer: (config: S3Config) =>
    Layer.unwrap(
      Effect.gen(function* () {
        const {
          bucketName,
          endpoint,
          region,
          accessKeyId,
          secretAccessKey,
          sessionToken,
        } = yield* Schema.decodeEffect(S3Config)(config).pipe(
          // Schema errors may include the input, which contains secrets.
          Effect.mapError(
            () => new FileStorageError({ message: "Invalid S3 configuration" }),
          ),
        );
        const credentials = Effect.succeed({
          accessKeyId: Redacted.make(accessKeyId),
          secretAccessKey: Redacted.make(secretAccessKey),
          sessionToken:
            sessionToken === undefined
              ? undefined
              : Redacted.make(sessionToken),
          region,
        });
        return layerWithCredentials({ bucket: bucketName }).pipe(
          Layer.provide(
            Layer.mergeAll(
              Layer.succeed(Credentials, credentials),
              // Distilled appends /bucket/key to the endpoint.
              Layer.succeed(
                Endpoint,
                Effect.succeed(endpoint?.href.replace(/\/+$/, "")),
              ),
              FetchHttpClient.layer,
            ),
          ),
        );
      }),
    ),
};

const storageFailure = (cause: unknown) =>
  new FileStorageError({ message: "S3 operation failed", cause });

const makeS3Storage = (options: { readonly bucket?: string }) =>
  Effect.gen(function* () {
    const bucket = yield* options.bucket === undefined
      ? Config.NonEmptyString("S3_BUCKET")
      : Schema.decodeEffect(Schema.NonEmptyString)(options.bucket);
    const s3Context = yield* Effect.context<
      Credentials | HttpClient.HttpClient
    >();
    const region = Context.getOrUndefined(s3Context, Region);
    const s3 = Effect.provideContext(
      s3Context.pipe(
        Context.pick(Credentials, Endpoint, HttpClient.HttpClient),
        // Some providers expose the signing region only on resolved credentials.
        Context.add(
          Region,
          region ??
            Context.get(s3Context, Credentials).pipe(
              Effect.map(({ region }) => region),
            ),
        ),
      ),
    );
    const object = (key: string) => ({ Bucket: bucket, Key: key });
    const get = Effect.fn("FileStorage.S3.get")(function* (
      key: string,
      range?: FileRange,
    ) {
      // The SDK can lose the status when a 404 has no readable body.
      // Keep it local to this request, including the last retry response.
      let empty404 = false;
      return yield* S3.getObject({
        ...object(key),
        ...(range ? { Range: `bytes=${range.start}-${range.end}` } : {}),
      }).pipe(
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
        Effect.filterOrFail(
          (response) =>
            !range ||
            response.ContentRange ===
              `bytes ${range.start}-${range.end}/${range.size}`,
          () => storageFailure("Unexpected object range"),
        ),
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
    });
    const head = (key: string) =>
      S3.headObject(object(key)).pipe(
        s3,
        Effect.catchTag("NotFound", () => Effect.succeed(null)),
        Effect.mapError(storageFailure),
      );
    const completed = (key: string, totalBytes: number) =>
      head(key).pipe(
        Effect.map((object) => object?.ContentLength === totalBytes),
      );
    const finish = Effect.fn("FileStorage.S3.finish")(
      function* (
        key: string,
        UploadId: string,
        count: number,
        partSize: number,
        totalBytes: number,
      ) {
        const target = { ...object(key), UploadId };
        const { Parts = [], IsTruncated } =
          yield* S3.listParts(target).pipe(s3);
        if (
          IsTruncated ||
          Parts.length !== count ||
          Parts.some(
            (p, i) =>
              p.PartNumber !== i + 1 ||
              !p.ETag ||
              p.Size !== Math.min(partSize, totalBytes - i * partSize),
          )
        )
          return yield* new FilePartsInvalid({
            message: "Missing or incorrectly sized upload parts",
          });
        yield* S3.completeMultipartUpload({
          ...target,
          MultipartUpload: {
            Parts: Parts.map(({ PartNumber, ETag }) => ({ PartNumber, ETag })),
          },
        }).pipe(s3);
      },
      (effect, key, _uploadId, _count, _partSize, totalBytes) =>
        effect.pipe(
          Effect.catchTag("NoSuchUpload", (error) =>
            completed(key, totalBytes).pipe(
              Effect.flatMap((done) =>
                done ? Effect.void : Effect.fail(storageFailure(error)),
              ),
            ),
          ),
          Effect.mapError((error) =>
            error._tag === "FilePartsInvalid" ? error : storageFailure(error),
          ),
        ),
    );
    const signing = {
      finish,
      signPart: (
        key: string,
        UploadId: string,
        PartNumber: number,
        ContentLength: number,
      ) =>
        presignRequest(
          S3.uploadPart,
          { ...object(key), UploadId, PartNumber, ContentLength },
          { expiresIn: 900 },
        ).pipe(
          s3,
          Effect.map(({ url }) => ({ url })),
          Effect.mapError(storageFailure),
        ),
      uploadUrl: (key: string, contentType: string, byteSize: number) =>
        presignRequest(
          S3.putObject,
          { ...object(key), ContentType: contentType, ContentLength: byteSize },
          { expiresIn: 900 },
        ).pipe(
          s3,
          Effect.map(({ url }) => url),
          Effect.mapError(storageFailure),
        ),
      downloadUrl: (key: string) =>
        presignS3Url({
          bucket,
          key,
          method: "GET",
          expiresIn: 900,
        }).pipe(s3, Effect.mapError(storageFailure)),
    };
    return {
      signing,
      start: (key: string, ContentType: string) =>
        S3.createMultipartUpload({ ...object(key), ContentType }).pipe(
          s3,
          Effect.map(({ UploadId }) => UploadId),
          Effect.filterOrFail(Schema.is(Schema.NonEmptyString), () =>
            storageFailure("Missing upload ID"),
          ),
          Effect.mapError(storageFailure),
        ),
      abort: (key: string, UploadId: string) =>
        S3.abortMultipartUpload({ ...object(key), UploadId }).pipe(
          s3,
          Effect.asVoid,
          Effect.catchTag("NoSuchUpload", () => Effect.void),
          Effect.mapError(storageFailure),
        ),
      size: (key: string) =>
        head(key).pipe(Effect.map((object) => object?.ContentLength)),
      part: Effect.fn("FileStorage.S3.part")(function* (
        key: string,
        UploadId: string,
        PartNumber: number,
        Body: Uint8Array,
        count: number,
        totalBytes: number,
        partSize: number,
      ) {
        const target = { ...object(key), UploadId };
        // Each intent owns a unique key. A retry after a lost completion
        // response must not PUT another large body to a consumed upload ID.
        if (PartNumber === count && (yield* completed(key, totalBytes))) return;
        const send = S3.uploadPart({
          ...target,
          PartNumber,
          Body,
          ContentLength: Body.length,
        }).pipe(s3, Effect.asVoid);
        // Another final PUT may have completed between the HEAD and this request.
        yield* send.pipe(
          Effect.catchTag("NoSuchUpload", (error) =>
            PartNumber === count
              ? completed(key, totalBytes).pipe(
                  Effect.flatMap((done) =>
                    done ? Effect.void : Effect.fail(storageFailure(error)),
                  ),
                )
              : Effect.fail(storageFailure(error)),
          ),
          Effect.mapError(storageFailure),
        );
        if (PartNumber === count)
          yield* finish(key, UploadId, count, partSize, totalBytes);
      }),
      get,
      remove: (key: string) =>
        S3.deleteObject(object(key)).pipe(
          s3,
          Effect.asVoid,
          Effect.mapError(storageFailure),
        ),
      exists: (key: string) =>
        head(key).pipe(Effect.map((object) => object !== null)),
      write: (key: string, bytes: Uint8Array, contentType: string) =>
        S3.putObject({
          ...object(key),
          Body: bytes,
          ContentLength: bytes.byteLength,
          ContentType: contentType,
        }).pipe(s3, Effect.asVoid, Effect.mapError(storageFailure)),
    } satisfies FileStore;
  });
