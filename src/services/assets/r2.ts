import { makeR2Binding as bind, type R2Options } from "../object-storage/r2.js";
import type { TransferRequest } from "../object-storage/transfers.js";
export type { R2Bucket as AssetR2Bucket } from "../object-storage/r2.js";
export type AssetR2Options<Body = ReadableStream<Uint8Array>> = Omit<
  R2Options<Body>,
  "bucketId"
> & { readonly bucketId?: string };

export const makeR2Binding = <Body>(options: R2Options<Body>) =>
  bind({ ...options, table: "asset_transfers" });
// Legacy single-bucket callers use the route as the binding identity.
const legacyBinding = <Body>(options: AssetR2Options<Body>) =>
  makeR2Binding({
    ...options,
    bucketId: options.bucketId ?? options.transferPath,
  });
export const makeR2Storage = <Body>(options: AssetR2Options<Body>) =>
  legacyBinding(options).storage;
export const handleAssetTransfer = <Body>(
  options: AssetR2Options<Body>,
  request: TransferRequest<Body>,
) => legacyBinding(options).handleTransfer(request);
