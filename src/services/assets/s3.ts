import * as S3 from "@distilled.cloud/s3";
import { Credentials } from "@distilled.cloud/s3/Credentials";
import { Endpoint } from "@distilled.cloud/s3/Endpoint";
import { Region } from "@distilled.cloud/s3/Region";
import { presignRequest, presignS3Url } from "@distilled.cloud/s3/Presign";
import { HttpClient, HttpClientResponse } from "effect/http";
import { Config, Context, Effect, Option, Schema, Stream } from "effect";
import { AssetStorageError, AssetUploadInvalid } from "./api.schema.js";

const storageFailure = (cause: unknown) =>
  new AssetStorageError({ message: "S3 operation failed", cause });

export const makeS3Storage = (options: { readonly bucket?: string }) =>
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
    type Range = { start: number; end: number; size: number };
    const get = Effect.fn("Assets.S3.get")(function* (
      key: string,
      range?: Range,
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
    const completed = (key: string, totalBytes: number) =>
      S3.headObject(object(key)).pipe(
        s3,
        Effect.map(({ ContentLength }) => ContentLength === totalBytes),
        Effect.catchTag("NotFound", () => Effect.succeed(false)),
        Effect.mapError(storageFailure),
      );
    const finish = Effect.fn("Assets.S3.finish")(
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
          return yield* new AssetUploadInvalid({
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
            error._tag === "AssetUploadInvalid" ? error : storageFailure(error),
          ),
        ),
    );
    return {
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
      start: (key: string, ContentType: string) =>
        S3.createMultipartUpload({ ...object(key), ContentType }).pipe(
          s3,
          Effect.map(({ UploadId }) => UploadId),
          Effect.filterOrFail(
            (id) => !!id,
            () => storageFailure("Missing upload ID"),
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
        S3.headObject(object(key)).pipe(
          s3,
          Effect.map((r) => r.ContentLength),
          Effect.mapError(storageFailure),
        ),
      part: Effect.fn("Assets.S3.part")(function* (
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
      read: (key: string, range?: Range) =>
        get(key, range).pipe(
          Effect.filterOrFail(
            (body) => body !== null,
            () => new AssetStorageError({ message: "File not found" }),
          ),
        ),
      remove: (key: string) =>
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
      write: (key: string, bytes: Uint8Array, contentType: string) =>
        S3.putObject({
          ...object(key),
          Body: bytes,
          ContentLength: bytes.byteLength,
          ContentType: contentType,
        }).pipe(s3, Effect.asVoid, Effect.mapError(storageFailure)),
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
  });
