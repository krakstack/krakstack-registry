import { Clock, Context, Effect, Layer, Option, Schema, Stream } from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { SqlClient, SqlSchema } from "effect/sql";
import {
  ObjectStorageError,
  ObjectTransfer,
  TransferPath,
  TransferToken,
  BucketId,
} from "./schema.js";
import { ObjectStorage, storageFailure, type ObjectStore } from "./index.js";
import { SqlCapabilities } from "../sql/index.js";
import { runSqlMigrations } from "../sql/migrations.js";
export { ObjectTransfer };

export interface TransferRequest<Body = ReadableStream<Uint8Array>> {
  readonly url: string;
  readonly method: string;
  readonly headers: Pick<Headers, "get">;
  readonly body: Body | null;
}

type Operation<A> = Effect.Effect<A, ObjectStorageError>;

export interface TransferOptions {
  readonly transferPath: string;
  /** Stable, unique identity of the private bucket in this database. */
  readonly bucketId: string;
  readonly table: string;
}

// The existing token column holds 36 characters. Store a scoped digest so
// sharing a table cannot turn a bearer URL into access to a different bucket.
const tokenKey = (scope: TransferOptions, method: string, token: string) =>
  Digest.Digest.use((digest) =>
    digest.digestHex(
      Digest.sha256,
      new TextEncoder().encode(
        JSON.stringify([
          scope.bucketId,
          scope.transferPath,
          scope.table,
          method,
          token,
        ]),
      ),
    ),
  ).pipe(
    Effect.provide(Digest.layerWebCrypto),
    Effect.map((hex) => hex.slice(0, 36)),
  );

/** Fill one bounded buffer, releasing each input chunk before reading the next. */
export const readExactBytes = <E>(
  source: Stream.Stream<Uint8Array, E>,
  size: number,
) =>
  Effect.gen(function* () {
    const bytes = new Uint8Array(size);
    let offset = 0;
    yield* Stream.runForEachWhile(source, (chunk) =>
      Effect.sync(() => {
        const start = offset;
        offset += chunk.byteLength;
        if (offset > size) return false;
        bytes.set(chunk, start);
        return true;
      }),
    );
    return offset === size ? bytes : null;
  });
/** Pair the server-side storage operations and transfer route with the same private bucket. */
export const makeTransferBinding = <Body>(
  options: TransferOptions & {
    readonly bucket: ObjectStore & {
      upload(
        transfer: typeof ObjectTransfer.Type,
        body: Body,
      ): Operation<204 | 400 | 412>;
    };
  },
) => {
  const { bucket, transferPath, table } = options;
  const storage = Effect.gen(function* () {
    yield* Schema.decodeEffect(TransferPath)(transferPath);
    yield* Schema.decodeEffect(BucketId)(options.bucketId);
    const db = (yield* SqlClient.SqlClient).withoutTransforms();
    return {
      url: Effect.fn("ObjectTransfers.url")(function* (
        token: string,
        method: "GET" | "PUT",
        transfer: typeof ObjectTransfer.Type,
      ) {
        const now = yield* Clock.currentTimeMillis;
        const key = yield* tokenKey(options, method, token);
        yield* db`DELETE FROM ${db(table)} WHERE expires_at <= ${now}`;
        yield* db`INSERT INTO ${db(table)} (token, method, object_key, mime_type, byte_size, checksum, expires_at)
        VALUES (${key}, ${method}, ${transfer.objectKey}, ${transfer.mimeType}, ${transfer.byteSize}, ${transfer.checksum.toLowerCase()}, ${now + 900_000})`;
        return `${transferPath}?token=${token}`;
      }),
      read: Effect.fn("ObjectTransfers.read")(function* (key: string) {
        const body = yield* bucket.get(key);
        if (!body)
          return yield* new ObjectStorageError({ message: "Object not found" });
        return body;
      }),
      exists: (key: string) => bucket.exists(key),
      remove: (key: string) => bucket.remove(key),
      write: (key: string, bytes: Uint8Array, contentType: string) =>
        bucket.put(key, bytes, contentType),
    };
  });

  const handleTransfer = Effect.fn("ObjectTransfers.handle")(function* (
    request: TransferRequest<Body>,
  ) {
    const db = (yield* SqlClient.SqlClient).withoutTransforms();
    const dialect = yield* SqlCapabilities.make(db);
    const now = yield* Clock.currentTimeMillis;
    const url = new URL(request.url);
    const token = Schema.decodeUnknownOption(TransferToken)(
      url.searchParams.get("token"),
    );
    const method = request.method;
    const deny = (status: number) =>
      new Response(null, { status, headers: { "cache-control": "no-store" } });
    if (
      url.pathname !== transferPath ||
      Option.isNone(token) ||
      (method !== "GET" && method !== "PUT")
    )
      return deny(404);
    // A database rollback cannot undo an object write. A nested transaction
    // would only release a savepoint and leave the claim reversible.
    if (
      method === "PUT" &&
      Option.isSome(yield* Effect.serviceOption(db.transactionService))
    )
      return deny(409);
    const key = yield* tokenKey(options, method, token.value);
    const found = yield* SqlSchema.findOneOption({
      Request: Schema.Void,
      Result: ObjectTransfer,
      execute:
        () => db`SELECT object_key AS "objectKey", mime_type AS "mimeType", byte_size AS "byteSize", checksum FROM ${db(table)}
      WHERE token = ${key} AND method = ${method} AND expires_at > ${now}`,
    })();
    if (Option.isNone(found)) return deny(404);
    const { objectKey, mimeType, byteSize } = found.value;
    if (method === "PUT") {
      const body = request.body;
      if (
        !body ||
        request.headers.get("content-type") !== mimeType ||
        request.headers.get("content-length") !== String(byteSize)
      )
        return deny(400);
      // Consume the capability before writing. Even buckets without conditional
      // PUT must never receive two concurrent writes for one upload.
      const predicate = db`token = ${key} AND method = 'PUT' AND expires_at > ${now}`;
      const remove = db`DELETE FROM ${db(table)} WHERE ${predicate}`;
      const claimed = yield* dialect.returning
        ? db`${remove} RETURNING token`
        : db.withTransaction(
            db`SELECT token FROM ${db(table)} WHERE ${predicate} FOR UPDATE`.pipe(
              Effect.tap(() => remove),
            ),
          );
      if (!claimed.length) return deny(404);
      return deny(yield* bucket.upload(found.value, body));
    }
    const body = yield* bucket.get(objectKey);
    if (!body) return deny(404);
    return new Response(Stream.toReadableStream(body), {
      headers: {
        "cache-control": "private, no-store",
        "content-type": mimeType,
        "content-security-policy": "default-src 'none'; sandbox",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
      },
    });
  });
  return { storage, transferPath, handleTransfer };
};

export const bindTransfers = Effect.fn("ObjectTransfers.bind")(function* (
  store: ObjectStore,
  options: TransferOptions,
) {
  const binding = makeTransferBinding<ReadableStream<Uint8Array>>({
    ...options,
    bucket: {
      get: (key) => store.get(key),
      exists: (key) => store.exists(key),
      remove: (key) => store.remove(key),
      put: (key, bytes, type) => store.put(key, bytes, type),
      upload: Effect.fnUntraced(function* (
        { objectKey, byteSize, checksum, mimeType }: typeof ObjectTransfer.Type,
        body: ReadableStream<Uint8Array>,
      ) {
        const source = Stream.fromReadableStream({
          evaluate: () => body,
          onError: storageFailure,
        });
        const bytes = yield* readExactBytes(source, byteSize);
        if (!bytes) return 400 as const;
        const digest = yield* Digest.Digest.use((service) =>
          service.digestHex(Digest.sha256, bytes),
        ).pipe(
          Effect.provide(Digest.layerWebCrypto),
          Effect.mapError(storageFailure),
        );
        if (digest !== checksum) return 400 as const;
        yield* store.put(objectKey, bytes, mimeType);
        return 204 as const;
      }),
    },
  });
  const db = yield* SqlClient.SqlClient;
  return {
    ...(yield* binding.storage),
    transferPath: options.transferPath,
    handleTransfer: (request: TransferRequest) =>
      binding
        .handleTransfer(request)
        .pipe(Effect.provideService(SqlClient.SqlClient, db)),
  };
});

export const transferStatements = (
  sql: SqlClient.SqlClient,
  db: Pick<SqlCapabilities, "name">,
  table: string,
) => {
  const mysql = db.name === "mysql";
  const index = sql(`${table}_expiry`);
  return [
    sql`CREATE TABLE IF NOT EXISTS ${sql(table)} (
      token VARCHAR(36) PRIMARY KEY NOT NULL, method TEXT NOT NULL, object_key TEXT NOT NULL,
      mime_type TEXT NOT NULL, byte_size INTEGER NOT NULL, checksum TEXT NOT NULL,
      expires_at BIGINT NOT NULL ${mysql ? sql`, INDEX ${index} (expires_at)` : sql``}
    ) ${mysql ? sql`ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin` : sql``}`,
    ...(mysql
      ? []
      : [
          sql`CREATE INDEX IF NOT EXISTS ${index} ON ${sql(table)} (expires_at)`,
        ]),
  ];
};

const makeTransfers = Effect.fn("ObjectTransfers.make")(function* (
  options: TransferOptions & {
    readonly sqliteTransactions?: "interactive" | "atomic-batch";
  },
) {
  const sql = (yield* SqlClient.SqlClient).withoutTransforms();
  const db = yield* SqlCapabilities.make(sql, options);
  const store = yield* ObjectStorage;
  const binding = yield* bindTransfers(store, options);
  yield* runSqlMigrations(sql, db, `${options.table}_migrations`, [
    {
      id: 1,
      name: "object_transfers",
      statements: transferStatements(sql, db, options.table),
    },
  ]);
  const random = yield* SecureRandom.SecureRandom.pipe(
    Effect.provide(SecureRandom.layerWebCrypto),
  );
  return {
    handleTransfer: binding.handleTransfer,
    url: Effect.fn("ObjectTransfers.issue")(function* (
      method: "GET" | "PUT",
      transfer: typeof ObjectTransfer.Type,
    ) {
      return yield* binding.url(
        yield* random.uuidV4(),
        method,
        yield* Schema.decodeEffect(ObjectTransfer)(transfer),
      );
    }),
  };
});
export class ObjectTransfers extends Context.Service<ObjectTransfers>()(
  "krakstack/ObjectTransfers",
  { make: makeTransfers },
) {
  static readonly layer = (options: Parameters<typeof makeTransfers>[0]) =>
    Layer.effect(this, makeTransfers(options));
}
