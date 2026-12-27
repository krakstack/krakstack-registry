import { Schema } from "effect";

// Preserve the original error tag for existing Assets consumers.
export class ObjectStorageError extends Schema.TaggedError<
  ObjectStorageError,
  { readonly brand: unique symbol }
>()("AssetStorageError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

export const TransferSize = Schema.Int.check(
  Schema.isBetween({ minimum: 1, maximum: 100 * 1024 * 1024 }),
).annotate({ identifier: "AssetUploadSize" });
export const ObjectTransfer = Schema.Struct({
  objectKey: Schema.NonEmptyString,
  mimeType: Schema.NonEmptyString.check(Schema.isPattern(/^[^\r\n]+$/)),
  byteSize: TransferSize,
  checksum: Schema.String.check(Schema.isPattern(/^[a-f\d]{64}$/i)),
}).annotate({ identifier: "ObjectTransfer" });
export const TransferToken = Schema.String.check(Schema.isUUID()).annotate({
  identifier: "TransferToken",
});
export const TransferPath = Schema.String.check(
  Schema.isPattern(/^\/(?!\/)[a-zA-Z0-9/_-]+$/),
).annotate({ identifier: "TransferPath" });
export const BucketId = Schema.NonEmptyString.annotate({
  identifier: "ObjectBucketId",
});
