import { Effect, Stream } from "effect";
import type {
  FileStore,
  FileRange,
  FileStorageError,
  FilePartsInvalid,
} from "../file-storage/index.js";
import { AssetStorageError, AssetUploadInvalid } from "./api.schema.js";

const failure = ({ message, cause }: FileStorageError) =>
  new AssetStorageError({ message, cause });
const operation =
  <Args extends unknown[], A>(
    run: (...args: Args) => Effect.Effect<A, FileStorageError>,
  ) =>
  (...args: Args) =>
    run(...args).pipe(Effect.mapError(failure));
const multipart =
  <Args extends unknown[]>(
    run: (
      ...args: Args
    ) => Effect.Effect<void, FileStorageError | FilePartsInvalid>,
  ) =>
  (...args: Args) =>
    run(...args).pipe(
      Effect.mapError((error) =>
        error._tag === "FilePartsInvalid"
          ? new AssetUploadInvalid({ message: error.message })
          : failure(error),
      ),
    );

// Keep the public Assets error contract independent of the storage provider.
export const assetStorage = (store: FileStore) => ({
  read: (key: string, range?: FileRange) =>
    store.get(key, range).pipe(
      Effect.mapError(failure),
      Effect.filterOrFail(
        (body) => body !== null,
        () => new AssetStorageError({ message: "File not found" }),
      ),
      Effect.map(Stream.mapError(failure)),
    ),
  write: operation(store.write),
  exists: operation(store.exists),
  size: operation(store.size),
  remove: operation(store.remove),
  start: operation(store.start),
  abort: operation(store.abort),
  part: multipart(store.part),
  signing: store.signing && {
    uploadUrl: operation(store.signing.uploadUrl),
    downloadUrl: operation(store.signing.downloadUrl),
    signPart: operation(store.signing.signPart),
    finish: multipart(store.signing.finish),
  },
});
