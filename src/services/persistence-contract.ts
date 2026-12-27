import {
  DeliverWebhookV1,
  Webhooks,
  WebhooksReceiver,
} from "@krak-stack/registry/webhooks";
import {
  migrateWebhooks,
  migrateWebhookReceiver,
} from "@krak-stack/registry/webhooks/migrations";
import { Events } from "@krak-stack/registry/events";
import { EventsReporting } from "@krak-stack/registry/events/reporting";
import { migrateEvents } from "@krak-stack/registry/events/migrations";
import { Effect, Layer, Redacted, Schema, DateTime } from "effect";
import { SqlClient } from "effect/sql";
import {
  RunnerHealth,
  Runners,
  RunnerStorage,
  Sharding,
  ShardingConfig,
  SqlMessageStorage,
} from "effect/cluster";
import { workflowEngineLayer } from "./workflow";
import { HttpClient, HttpClientResponse } from "effect/http";
import { Digest, Mac, SecureRandom } from "effect/crypto";
import { Hex } from "effect/encoding";
import { OtlpResource } from "effect/observability";
import { BrowserCrypto } from "@effect/platform-browser";
import { Otlp } from "./opentelemetry";
import { OtlpEvents } from "./opentelemetry/events";
import { ObjectStorage } from "@krak-stack/registry/object-storage";
import { ObjectTransfers } from "@krak-stack/registry/object-transfers";
import { SqlCapabilities } from "@krak-stack/registry/sql";
import { runSqlMigrations } from "@krak-stack/registry/sql-migrations";

// A standalone storage consumer has no Assets tables or provider credentials.
const storageContract = Effect.gen(function* () {
  const sql = (yield* SqlClient.SqlClient).withoutTransforms();
  const db = yield* SqlCapabilities.make(sql);
  const table = `files_${crypto.randomUUID().slice(-12)}`;
  const ledger = `${table}_migrations`;
  const probe = sql(`${table}_probe`);
  yield* Effect.addFinalizer(() =>
    Effect.gen(function* () {
      yield* sql`DROP TABLE IF EXISTS ${probe}`;
      yield* sql`DROP TABLE IF EXISTS ${sql(table)}`;
      yield* sql`DROP TABLE IF EXISTS ${sql(ledger)}`;
    }).pipe(Effect.orDie),
  );
  const options = { table, transferPath: "/files", bucketId: "reports" };
  const store = yield* ObjectStorage;
  const bound = yield* ObjectStorage.pipe(
    Effect.provide(
      ObjectStorage.layerBinding(
        Effect.succeed({
          get: (key) =>
            store.get(key).pipe(Effect.map((body) => (body ? { body } : null))),
          head: (key) =>
            store.exists(key).pipe(Effect.map((found) => (found ? {} : null))),
          put: (key, bytes) => store.put(key, bytes),
          delete: (key) => store.remove(key),
        }),
      ),
    ),
  );
  const transfers = yield* ObjectTransfers.make(options);
  const replay = yield* runSqlMigrations(sql, db, ledger, [
    {
      id: 1,
      name: "object_transfers",
      statements: [sql`DELETE FROM ${sql(table)}`],
    },
  ]);
  if (replay.length) return yield* Effect.fail("Repeated transfer migration");
  const renamed = yield* Effect.flip(
    runSqlMigrations(sql, db, ledger, [
      { id: 1, name: "renamed", statements: [] },
    ]),
  );
  if (renamed._tag !== "MigrationError") return yield* renamed;
  // MySQL can commit the first DDL even though the next statement fails.
  // A retry must still run the migration and record success exactly once.
  const migration = { id: 2, name: "test_retry" };
  const create = sql`CREATE TABLE IF NOT EXISTS ${probe} (id INTEGER PRIMARY KEY)`;
  const failed = yield* Effect.flip(
    runSqlMigrations(sql, db, ledger, [
      {
        ...migration,
        statements: [
          create,
          sql`INSERT INTO ${probe} (missing_column) VALUES (1)`,
        ],
      },
    ]),
  );
  if (failed._tag !== "SqlError") return yield* failed;
  const retried = yield* runSqlMigrations(sql, db, ledger, [
    {
      ...migration,
      statements: [create, sql`INSERT INTO ${probe} (id) VALUES (1)`],
    },
  ]);
  if (retried.length !== 1)
    return yield* Effect.fail("Failed migration recorded as complete");
  const fourth = {
    id: 4,
    name: "fourth",
    statements: [sql`INSERT INTO ${probe} (id) VALUES (4)`],
  };
  const racers = yield* Effect.all(
    [
      runSqlMigrations(sql, db, ledger, [fourth]),
      runSqlMigrations(sql, db, ledger, [fourth]),
    ],
    { concurrency: 2 },
  );
  if (racers.flat().length !== 1)
    return yield* Effect.fail("Concurrent migration applied twice");
  const late = yield* Effect.flip(
    runSqlMigrations(sql, db, ledger, [
      {
        id: 3,
        name: "late",
        statements: [sql`INSERT INTO ${probe} (id) VALUES (3)`],
      },
      fourth,
    ]),
  );
  if (late._tag !== "MigrationError" || late.kind !== "BadState")
    return yield* Effect.fail("Out-of-order migration accepted");
  const key = "original.txt";
  const data = new TextEncoder().encode("hello");
  yield* bound.put(key, data);
  data.fill(0);
  const file = {
    objectKey: key,
    mimeType: "text/plain",
    byteSize: 5,
    checksum:
      "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
  };
  const url = yield* transfers.url("GET", file);
  const request = new Request(new URL(url, "https://storage.example"));
  const response = yield* transfers.handleTransfer(request);
  if ((yield* Effect.promise(() => response.text())) !== "hello")
    return yield* Effect.fail("Unexpected object contents");
  const other = yield* ObjectTransfers.make({
    ...options,
    bucketId: "private",
  });
  const moved = yield* ObjectTransfers.make({
    ...options,
    transferPath: "/other",
  });
  if (
    (yield* other.handleTransfer(request)).status !== 404 ||
    (yield* moved.handleTransfer(
      new Request(request.url.replace("/files?", "/other?")),
    )).status !== 404
  )
    return yield* Effect.fail("Transfer escaped the issuing bucket or route");
  yield* store.remove(key);
  if ((yield* transfers.handleTransfer(request)).status !== 404)
    return yield* Effect.fail("Deleted object still visible");
  const upload = yield* transfers.url("PUT", file);
  const put = () =>
    new Request(new URL(upload, "https://storage.example"), {
      method: "PUT",
      body: "hello",
      headers: { "content-type": "text/plain", "content-length": "5" },
    });
  const nested = yield* sql
    .withTransaction(
      transfers
        .handleTransfer(put())
        .pipe(Effect.flatMap((result) => Effect.fail(result.status))),
    )
    .pipe(Effect.flip);
  if (nested !== 409 || (yield* store.exists(key)))
    return yield* Effect.fail("Non-transactional write escaped rollback");
  if (
    (yield* other.handleTransfer(put())).status !== 404 ||
    (yield* transfers.handleTransfer(put())).status !== 204 ||
    (yield* transfers.handleTransfer(put())).status !== 404
  )
    return yield* Effect.fail("Expected exactly one authorized upload");
}).pipe(Effect.provide(ObjectStorage.layerMemory));

// Shared by the two local hosts and the bundled workerd fixture.
export const persistenceContract = Effect.gen(function* () {
  const sql = (yield* SqlClient.SqlClient).withoutTransforms();
  const organizationId = `tenant-${crypto.randomUUID()}`;
  const scope = { organizationId };
  yield* sql.onDialect({
    sqlite: () => sql`PRAGMA foreign_keys = ON`.pipe(Effect.asVoid),
    pg: () => Effect.void,
    mysql: () => Effect.void,
    mssql: () => Effect.die("Unsupported test database"),
    clickhouse: () => Effect.die("Unsupported test database"),
  });
  yield* storageContract;
  yield* migrateWebhooks;
  yield* migrateWebhookReceiver;
  yield* migrateEvents;
  const hooks = yield* Webhooks.make;
  const receiver = yield* WebhooksReceiver.make;
  const analytics = yield* Events.make({
    serviceName: organizationId,
    origin: "https://example.com",
    secret: Redacted.make("test-secret-at-least-thirty-two-characters"),
  });
  const reporting = yield* EventsReporting.make({
    serviceName: organizationId,
  });
  const payload = {
    url: "https://example.com/hook",
    enabled: true,
    description: null,
    events: ["paid"],
    customHeaders: { example: "yes" },
  };
  const endpoint = {
    ...scope,
    ...(yield* hooks.create({ ...scope, payload })),
  };
  yield* Effect.addFinalizer(() =>
    Effect.gen(function* () {
      yield* sql`DELETE FROM webhook_deliveries WHERE webhook_id=${endpoint.id}`;
      yield* sql`DELETE FROM webhooks WHERE organization_id=${organizationId}`;
      yield* sql`DELETE FROM webhook_publications WHERE organization_id=${organizationId}`;
      yield* sql`DELETE FROM webhook_receipts WHERE receiver=${organizationId}`;
      yield* sql`DELETE FROM events WHERE service_name=${organizationId}`;
    }).pipe(Effect.orDie),
  );
  const event = {
    ...scope,
    eventId: "one",
    event: "paid",
    data: { a: true, b: 2 },
  };
  const track = {
    eventId: "one",
    name: "purchase",
    identity: { organizationId, userId: "customer" },
  };
  const rollback = yield* sql
    .withTransaction(
      Effect.gen(function* () {
        yield* hooks.publish(event);
        yield* analytics.track(track);
        return yield* Effect.fail("abort");
      }),
    )
    .pipe(Effect.flip);
  if (rollback !== "abort") return yield* Effect.fail(rollback);
  const empty = yield* hooks.get(endpoint);
  const initial = yield* analytics.track(track);
  const replay = yield* analytics.track(track);
  const query = { page: 0, pageSize: 10 };
  const recorded = yield* reporting.listEvents({ ...scope, query });
  const hidden = yield* reporting.listEvents({
    organizationId: organizationId.toUpperCase(),
    query,
  });
  yield* hooks.publish(event);
  yield* hooks.publish({ ...event, data: { b: 2, a: true } });
  const conflict = yield* hooks
    .publish({ ...event, data: null })
    .pipe(Effect.flip);
  const updated = yield* hooks.update({
    ...endpoint,
    payload: { ...payload, name: "Renamed" },
  });
  const other = yield* hooks.get({
    ...endpoint,
    organizationId: organizationId.toUpperCase(),
  });
  const deliveries = yield* hooks.listDeliveries({
    ...endpoint,
    ...query,
    globalFilter: "paid",
  });
  const delivery = deliveries?.data[0];
  if (!delivery) return yield* Effect.fail("Expected a delivery");
  let requests = 0;
  const client = HttpClient.make((request) =>
    Effect.sync(() => {
      requests++;
      return HttpClientResponse.fromWeb(
        request,
        new Response(null, { status: 204 }),
      );
    }),
  );
  const execute = DeliverWebhookV1.execute({ ...scope, id: delivery.id });
  // Isolate the runner from any other workflows on the fixture database.
  const prefix = `test_${organizationId.slice(-12)}`;
  yield* Effect.addFinalizer(() =>
    Effect.forEach(
      ["replies", "messages", "migrations"],
      (name) => sql`DROP TABLE IF EXISTS ${sql(`${prefix}_${name}`)}`,
      { discard: true },
    ).pipe(Effect.orDie),
  );
  const runner = Sharding.layer.pipe(
    Layer.provideMerge(Runners.layerNoop),
    Layer.provideMerge(SqlMessageStorage.layerWith({ prefix })),
    Layer.provide([
      RunnerStorage.layerMemory,
      RunnerHealth.layerNoop,
      ShardingConfig.layerDefaults,
      Digest.layerWebCrypto,
    ]),
  );
  const deliver = execute.pipe(
    Effect.provide(Webhooks.workflowLayer),
    Effect.provideService(HttpClient.HttpClient, client),
    Effect.provide(workflowEngineLayer.pipe(Layer.provide(runner))),
    Effect.timeout("8 seconds"),
  );
  yield* deliver;
  // Rebuild the runner so replay must use the persisted workflow result.
  yield* deliver;
  const stats = yield* hooks.statistics({ ...endpoint, interval: "hour" });
  const secret = Redacted.make("contract-secret");
  const body = '{"ok":true}';
  const timestamp = DateTime.formatIso(yield* DateTime.now);
  const mac = yield* Mac.Mac;
  const encoder = new TextEncoder();
  const key = yield* Mac.key(
    Mac.hmacSha256,
    encoder.encode(Redacted.value(secret)),
  );
  const signature = Hex.encode(
    yield* mac.sign(key, encoder.encode(`one.${timestamp}.${body}`)),
  );
  let calls = 0;
  const receive = receiver.receive({
    receiver: organizationId,
    secret,
    body,
    headers: {
      "webhook-id": "one",
      "webhook-timestamp": timestamp,
      "webhook-signature": signature,
    },
    schema: Schema.Json,
    handle: () =>
      Effect.sync(() => {
        calls++;
      }),
  });
  const failed = yield* sql
    .withTransaction(receive.pipe(Effect.andThen(Effect.fail("abort"))))
    .pipe(Effect.flip);
  if (failed !== "abort") return yield* Effect.fail(failed);
  calls = 0;
  yield* receive;
  const duplicate = yield* receive;
  return {
    rollback: empty?.deliveries.length === 0 && initial.inserted,
    tracking:
      !replay.inserted && recorded.meta.total === 1 && hidden.meta.total === 0,
    publication:
      conflict._tag === "WebhookError" &&
      deliveries?.meta.total === 1 &&
      deliveries.data[0]?.event === "paid",
    statistics:
      requests === 1 &&
      stats?.success === 1 &&
      stats.buckets.some((b) => b.success === 1),
    scoped:
      updated?.name === "Renamed" &&
      updated.headers?.example === "yes" &&
      !other,
    receipt: duplicate.duplicate && calls === 1,
    deletion:
      (yield* hooks.delete(endpoint))?.success === true &&
      !(yield* hooks.get(endpoint)) &&
      (yield* sql`SELECT id FROM webhook_deliveries WHERE webhook_id=${endpoint.id}`)
        .length === 0,
  };
}).pipe(
  Effect.scoped,
  Effect.provide(
    Layer.mergeAll(
      Layer.succeed(Otlp, { resource: OtlpResource.fromConfig() }),
      OtlpEvents.disabledLayer,
      BrowserCrypto.layer,
      Mac.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto)),
    ),
  ),
);
