import { makeS3Storage } from "../file-storage/s3.js";
import { Assets as BoundAssets, type AssetsOptions } from "./bound.js";

export * from "./bound.js";
export { S3Credentials, S3Endpoint } from "../file-storage/s3-context.js";

export class Assets extends BoundAssets {
  static readonly layerWithoutMigrations = <
    SE = never,
    SR = never,
    PE = never,
    PR = never,
  >(
    options: AssetsOptions<SE, SR, PE, PR> = {},
  ) =>
    this.layerWithStorage(makeS3Storage(options), {
      ...options,
      migrate: false,
    });

  static readonly layerWith = <SE = never, SR = never, PE = never, PR = never>(
    options: AssetsOptions<SE, SR, PE, PR>,
  ) => this.layerWithStorage(makeS3Storage(options), options);

  static readonly layer = this.layerWith({});
}
