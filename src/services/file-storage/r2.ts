import type {
  R2Bucket,
  R2Object,
  R2UploadedPart,
} from "@cloudflare/workers-types";
import { Effect, Layer, Stream } from "effect";
import { FileStorageError, FilePartsInvalid } from "./schema.js";
import { FileStorage, type FileStore } from "./index.js";
export type { R2Bucket };

const failure = (cause: unknown) =>
  new FileStorageError({ message: "R2 operation failed", cause });
const call = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: failure });

export const R2FileStorage = {
  layer: (bucket: R2Bucket) =>
    Layer.succeed(FileStorage, makeR2Storage(bucket)),
};

const makeR2Storage = (bucket: R2Bucket): FileStore => {
  const head = (key: string) => call(() => bucket.head(key));
  // R2 has no ListParts. Persist only the ETags, one per verified part, so
  // retries overwrite the same receipt and different Workers can finish.
  const prefix = (id: string) => `asset-parts/${encodeURIComponent(id)}/`;
  const receipts = Effect.fn("FileStorage.R2.receipts")(function* (id: string) {
    const objects: R2Object[] = [];
    let cursor: string | undefined;
    do {
      const page = yield* call(() =>
        bucket.list({
          prefix: prefix(id),
          cursor,
          include: ["customMetadata"],
        }),
      );
      objects.push(...page.objects);
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    return objects;
  });
  const clear = (objects: R2Object[]) =>
    objects.length
      ? call(() => bucket.delete(objects.map((o) => o.key)))
      : Effect.void;
  return {
    size: (key) => head(key).pipe(Effect.map((o) => o?.size)),
    exists: (key) => head(key).pipe(Effect.map((o) => o !== null)),
    remove: (key) => call(() => bucket.delete(key)),
    write: (key, bytes, contentType) =>
      call(() =>
        bucket.put(key, bytes, { httpMetadata: { contentType } }),
      ).pipe(Effect.asVoid),
    get: (key, range) =>
      Effect.gen(function* () {
        const options = range
          ? {
              range: {
                offset: range.start,
                length: range.end - range.start + 1,
              },
            }
          : undefined;
        const object = yield* call(() => bucket.get(key, options));
        if (!object) return null;
        if (
          range &&
          (object.size !== range.size ||
            !object.range ||
            !("offset" in object.range) ||
            object.range.offset !== range.start ||
            object.range.length !== options?.range.length)
        )
          return yield* failure("Unexpected object range");
        return Stream.fromAsyncIterable(object.body, failure);
      }),
    start: (key, contentType) =>
      call(() =>
        bucket.createMultipartUpload(key, { httpMetadata: { contentType } }),
      ).pipe(Effect.map(({ uploadId }) => uploadId)),
    abort: (key, id) =>
      Effect.gen(function* () {
        yield* call(() => bucket.resumeMultipartUpload(key, id).abort());
        yield* clear(yield* receipts(id));
      }),
    part: (key, id, number, bytes, count, totalBytes) =>
      Effect.gen(function* () {
        const last = number === count;
        const completed = head(key).pipe(
          Effect.map((o) => o?.size === totalBytes),
        );
        if (last && (yield* completed)) {
          yield* clear(yield* receipts(id));
          return;
        }
        const upload = () => bucket.resumeMultipartUpload(key, id);
        const send = Effect.gen(function* () {
          const part = yield* call(() => upload().uploadPart(number, bytes));
          if (!last) {
            yield* call(() =>
              bucket.put(prefix(id) + number, new Uint8Array(), {
                customMetadata: { etag: part.etag },
              }),
            );
            return;
          }
          const objects = yield* receipts(id);
          const tags = new Map(
            objects.map((o) => [o.key, o.customMetadata?.etag]),
          );
          const parts: R2UploadedPart[] = [];
          for (let i = 1; i < count; i++) {
            const etag = tags.get(prefix(id) + i);
            if (!etag)
              return yield* new FilePartsInvalid({
                message: "Missing upload parts",
              });
            parts.push({ partNumber: i, etag });
          }
          yield* call(() => upload().complete([...parts, part]));
          return objects;
        });
        if (!last) return yield* send.pipe(Effect.asVoid);
        const objects = yield* send.pipe(
          Effect.catch((error) =>
            completed.pipe(
              Effect.flatMap((done) =>
                done ? receipts(id) : Effect.fail(error),
              ),
            ),
          ),
        );
        if (objects) yield* clear(objects);
      }),
  };
};
