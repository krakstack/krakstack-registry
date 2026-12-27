import { Context, Effect, Layer } from "effect";
import {
  bindBucket,
  FileStorage,
  type BucketBinding,
} from "../file-storage/index.js";
import {
  bindTransfers,
  type TransferOptions,
} from "../file-storage/transfers.js";

export type { BucketBinding as AssetBucket } from "../file-storage/index.js";
export type { TransferRequest as AssetTransferRequest } from "../file-storage/transfers.js";

type BindingOptions = Omit<TransferOptions, "table">;
const make = Effect.fn("AssetStorage.bind")(function* <E, R>(
  bucket: BucketBinding<E, R>,
  options: BindingOptions,
) {
  return yield* bindTransfers(yield* bindBucket(bucket), {
    ...options,
    table: "asset_transfers",
  });
});

export class AssetStorage extends Context.Service<AssetStorage>()(
  "krakstack/AssetStorage",
  { make },
) {
  static readonly layerFromStorage = (options: BindingOptions) =>
    Layer.effect(
      this,
      FileStorage.use((store) =>
        bindTransfers(store, { ...options, table: "asset_transfers" }),
      ),
    );
  static readonly layer = <E, R>(
    bucket: BucketBinding<E, R>,
    options: BindingOptions,
  ) => Layer.effect(this, make(bucket, options));
}
