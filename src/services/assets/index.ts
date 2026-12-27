import { Effect } from "effect";
import { storageFailure } from "../object-storage/index.js";
import { makeS3Storage, type S3Options } from "../object-storage/s3.js";
import {
  Assets as BoundAssets,
  type AssetsOptions,
  type AssetObjectStore,
} from "./bound.js";

export * from "./bound.js";
export { S3Credentials, S3Endpoint } from "../object-storage/s3-context.js";

const s3Storage = (options: S3Options) =>
  makeS3Storage(options).pipe(
    Effect.map((store): AssetObjectStore => ({
      read: (key) => store.read(key).pipe(Effect.mapError(storageFailure)),
      write: (key, bytes, type) =>
        store.write(key, bytes, type).pipe(Effect.mapError(storageFailure)),
      exists: (key) => store.exists(key).pipe(Effect.mapError(storageFailure)),
      remove: (key) => store.remove(key).pipe(Effect.mapError(storageFailure)),
      url: (token, method, file) =>
        store.url(token, method, file).pipe(Effect.mapError(storageFailure)),
    })),
  );

export class Assets extends BoundAssets {
  static readonly layerWithoutMigrations = <
    SE = never,
    SR = never,
    PE = never,
    PR = never,
  >(
    options: AssetsOptions<SE, SR, PE, PR> = {},
  ) =>
    this.layerWithStorage(s3Storage(options), { ...options, migrate: false });

  static readonly layerWith = <SE = never, SR = never, PE = never, PR = never>(
    options: AssetsOptions<SE, SR, PE, PR>,
  ) => this.layerWithStorage(s3Storage(options), options);

  static readonly layer = this.layerWith({});
}
