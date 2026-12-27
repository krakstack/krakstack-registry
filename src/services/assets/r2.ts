import { Clock, Effect, Option, Schema, Stream } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import {
  AssetStorageError,
  AssetTransfer,
  AssetUploadSchema,
} from "./api.schema.js";
import { AssetRelativeUrl } from "./schema.js";

export interface AssetR2Bucket {
  get(
    key: string,
  ): Promise<{ readonly body: ReadableStream<Uint8Array> } | null>;
  head(key: string): Promise<object | null>;
  put(
    key: string,
    value: Uint8Array | ReadableStream<Uint8Array>,
    options: {
      httpMetadata: { contentType: string };
      sha256?: string;
      onlyIf?: { etagDoesNotMatch: string };
    },
  ): Promise<unknown>;
  delete(key: string): Promise<void>;
}

export interface AssetR2Options {
  readonly bucket: AssetR2Bucket;
  /** Same-origin path mounted by the Worker. */
  readonly transferPath: string;
}

const failure = (cause: unknown) =>
  new AssetStorageError({ message: "R2 operation failed", cause });
const r2 = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: failure });

export const makeR2Storage = Effect.fn("Assets.makeR2Storage")(function* ({
  bucket,
  transferPath,
}: AssetR2Options) {
  yield* Schema.decodeEffect(
    AssetRelativeUrl.check(Schema.isPattern(/^\/[a-zA-Z0-9/_-]+$/)),
  )(transferPath);
  const db = yield* SqlClient.SqlClient;
  return {
    url: Effect.fn("Assets.transferUrl")(function* (
      token: string,
      method: "GET" | "PUT",
      transfer: typeof AssetTransfer.Type,
    ) {
      const now = yield* Clock.currentTimeMillis;
      yield* db.batch([
        db`DELETE FROM asset_transfers WHERE expires_at <= ${now}`,
        db`INSERT INTO asset_transfers (token, method, object_key, mime_type, byte_size, checksum, expires_at)
        VALUES (${token}, ${method}, ${transfer.objectKey}, ${transfer.mimeType}, ${transfer.byteSize}, ${transfer.checksum.toLowerCase()}, ${now + 900_000})`,
      ]);
      return `${transferPath}?token=${token}`;
    }),
    read: Effect.fn("Assets.readR2")(function* (key: string) {
      const object = yield* r2(() => bucket.get(key));
      if (!object)
        return yield* new AssetStorageError({ message: "Object not found" });
      return Stream.fromReadableStream({
        evaluate: () => object.body,
        onError: failure,
      });
    }),
    exists: (key: string) =>
      r2(() => bucket.head(key)).pipe(Effect.map((value) => value !== null)),
    remove: (key: string) => r2(() => bucket.delete(key)),
    write: (key: string, bytes: Uint8Array, contentType: string) =>
      r2(() => bucket.put(key, bytes, { httpMetadata: { contentType } })),
  };
});

/** Route only the configured path here. The bearer token never selects an arbitrary R2 key. */
export const handleAssetTransfer = Effect.fn("Assets.handleTransfer")(
  function* ({ bucket, transferPath }: AssetR2Options, request: Request) {
    const db = yield* SqlClient.SqlClient;
    const now = yield* Clock.currentTimeMillis;
    const url = new URL(request.url);
    const token = Schema.decodeUnknownOption(
      AssetUploadSchema.fields.uploadToken,
    )(url.searchParams.get("token"));
    const method = request.method;
    const deny = (status: number) =>
      new Response(null, { status, headers: { "cache-control": "no-store" } });
    if (
      url.pathname !== transferPath ||
      Option.isNone(token) ||
      (method !== "GET" && method !== "PUT")
    )
      return deny(404);
    const found = yield* SqlSchema.findOneOption({
      Request: Schema.Void,
      Result: AssetTransfer,
      execute:
        () => db`SELECT object_key, mime_type, byte_size, checksum FROM asset_transfers
      WHERE token = ${token.value} AND method = ${method} AND expires_at > ${now}`,
    })();
    if (Option.isNone(found)) return deny(404);
    const { objectKey, mimeType, byteSize, checksum } = found.value;
    if (method === "PUT") {
      const body = request.body;
      if (
        !body ||
        request.headers.get("content-type") !== mimeType ||
        request.headers.get("content-length") !== String(byteSize)
      )
        return deny(400);
      const stored = yield* r2(() =>
        bucket.put(objectKey, body, {
          httpMetadata: { contentType: mimeType },
          sha256: checksum,
          onlyIf: { etagDoesNotMatch: "*" },
        }),
      );
      if (stored === null) return deny(412);
      yield* db`DELETE FROM asset_transfers WHERE token = ${token.value}`;
      return deny(204);
    }
    const object = yield* r2(() => bucket.get(objectKey));
    if (!object) return deny(404);
    return new Response(object.body, {
      headers: {
        "cache-control": "private, no-store",
        "content-type": mimeType,
        "content-security-policy": "default-src 'none'; sandbox",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
      },
    });
  },
);
