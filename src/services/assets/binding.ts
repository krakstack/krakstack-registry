import { Context, Effect, Layer } from "effect";
import {
  bindBucket,
  ObjectStorage,
  type ObjectBucket,
} from "../object-storage/index.js";
import {
  bindTransfers,
  type TransferOptions,
} from "../object-storage/transfers.js";

export type { ObjectBucket as AssetBucket } from "../object-storage/index.js";
export type { TransferRequest as AssetTransferRequest } from "../object-storage/transfers.js";

type BindingOptions = Omit<TransferOptions, "table">;
const make = Effect.fn("AssetStorage.bind")(function* <E, R>(
  bucket: ObjectBucket<E, R>,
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
      ObjectStorage.use((store) =>
        bindTransfers(store, { ...options, table: "asset_transfers" }),
      ),
    );
  static readonly layer = <E, R>(
    bucket: ObjectBucket<E, R>,
    options: BindingOptions,
  ) => Layer.effect(this, make(bucket, options));
}
