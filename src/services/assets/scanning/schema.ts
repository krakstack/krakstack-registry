import { Schema } from "effect";

export const AssetScanVerdict = Schema.TaggedUnion({
  Clean: {},
  Detected: {},
  Unscannable: {},
}).annotate({ identifier: "AssetScanVerdict" });

export class AssetScanError extends Schema.TaggedError<
  AssetScanError,
  { readonly brand: unique symbol }
>()("AssetScanError", { message: Schema.String }) {}
