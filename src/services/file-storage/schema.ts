import { Schema } from "effect";

export const S3Config = Schema.Struct({
  bucketName: Schema.NonEmptyString,
  region: Schema.NonEmptyString,
  endpoint: Schema.optional(
    Schema.URLFromString.check(
      Schema.makeFilter(
        (url) =>
          (url.protocol === "https:" || url.protocol === "http:") &&
          !url.username &&
          !url.password &&
          !url.search &&
          !url.hash,
      ),
    ),
  ),
  accessKeyId: Schema.NonEmptyString,
  secretAccessKey: Schema.NonEmptyString,
  sessionToken: Schema.optional(Schema.NonEmptyString),
}).annotate({ identifier: "FileStorageS3Config" });
export type S3Config = typeof S3Config.Encoded;

export class FileStorageError extends Schema.TaggedError<
  FileStorageError,
  { readonly brand: unique symbol }
>()("FileStorageError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

export class FilePartsInvalid extends Schema.TaggedError<
  FilePartsInvalid,
  { readonly brand: unique symbol }
>()("FilePartsInvalid", { message: Schema.String }) {}
