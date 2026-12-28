import { Context, type Effect, type Stream } from "effect";
import { FileStorageError, FilePartsInvalid } from "./schema.js";
export { FileStorageError, FilePartsInvalid };

export type FileRange = { start: number; end: number; size: number };
type Stored<A> = Effect.Effect<A, FileStorageError>;

/** Direct transfers. Each multipart key belongs to one upload attempt. */
export interface FileStore {
  readonly get: (
    key: string,
    range?: FileRange,
  ) => Stored<Stream.Stream<Uint8Array, FileStorageError> | null>;
  readonly write: (
    key: string,
    bytes: Uint8Array,
    contentType: string,
  ) => Stored<void>;
  readonly remove: (key: string) => Stored<void>;
  /** Undefined when the object is missing or the provider omitted its length. */
  readonly size: (key: string) => Stored<number | undefined>;
  readonly exists: (key: string) => Stored<boolean>;
  readonly start: (key: string, contentType: string) => Stored<string>;
  readonly abort: (key: string, uploadId: string) => Stored<void>;
  /** The caller verifies each part. Seal on the final part, accepting retries. */
  readonly part: (
    key: string,
    uploadId: string,
    partNumber: number,
    bytes: Uint8Array,
    count: number,
    totalBytes: number,
    partSize: number,
  ) => Effect.Effect<void, FileStorageError | FilePartsInvalid>;
  readonly signing?: {
    readonly uploadUrl: (
      key: string,
      contentType: string,
      byteSize: number,
    ) => Stored<string>;
    readonly downloadUrl: (key: string) => Stored<string>;
    readonly signPart: (
      key: string,
      id: string,
      number: number,
      length: number,
    ) => Stored<{ url: string }>;
    readonly finish: (
      key: string,
      id: string,
      count: number,
      partSize: number,
      totalBytes: number,
    ) => Effect.Effect<void, FileStorageError | FilePartsInvalid>;
  };
}

export class FileStorage extends Context.Service<FileStorage, FileStore>()(
  "krakstack/FileStorage",
) {}
