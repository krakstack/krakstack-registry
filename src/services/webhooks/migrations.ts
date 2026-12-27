import { Effect, Layer } from "effect";
import { Migrator, SqlClient } from "effect/sql";
import { webhookSql } from "./sql";

// Existing Kokobi tables are adopted in place; secrets, IDs and pending work survive.
export const webhookMigrations = Migrator.fromRecord({
  "1_webhooks_initial": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`CREATE TABLE IF NOT EXISTS webhooks (
      id text PRIMARY KEY, organization_id text NOT NULL, url text NOT NULL,
      description text, headers jsonb, events jsonb, secret text NOT NULL,
      enabled boolean NOT NULL DEFAULT true,
      created_at timestamp NOT NULL DEFAULT now(), updated_at timestamp NOT NULL DEFAULT now()
    )`;
    yield* sql`CREATE TABLE IF NOT EXISTS webhook_deliveries (
      id text PRIMARY KEY, webhook_id text NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
      event text NOT NULL, data jsonb NOT NULL DEFAULT '{}', status text NOT NULL DEFAULT 'pending',
      completed_at timestamp, retry_at timestamp NOT NULL DEFAULT now(), retries integer NOT NULL DEFAULT 0,
      created_at timestamp NOT NULL DEFAULT now(), updated_at timestamp NOT NULL DEFAULT now()
    )`;
    yield* sql`ALTER TABLE webhook_deliveries ADD COLUMN IF NOT EXISTS event_id text`;
    yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS krakstack_webhook_event_endpoint ON webhook_deliveries (webhook_id, event_id) WHERE event_id IS NOT NULL`;
    yield* sql`CREATE INDEX IF NOT EXISTS krakstack_webhook_pending ON webhook_deliveries (retry_at) WHERE status = 'pending'`;
    yield* sql`CREATE INDEX IF NOT EXISTS krakstack_webhook_organization ON webhooks (organization_id)`;
    yield* sql`CREATE TABLE IF NOT EXISTS webhook_publications (
      organization_id text NOT NULL, event_id text NOT NULL, event text NOT NULL, data jsonb NOT NULL,
      PRIMARY KEY (organization_id, event_id)
    )`;
  }),
  "2_webhook_names": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`ALTER TABLE webhooks ADD COLUMN name text`;
    yield* sql`UPDATE webhooks SET name = url WHERE name IS NULL`;
    yield* sql`ALTER TABLE webhook_deliveries ADD COLUMN error text`;
  }),
});
const migrateOriginalWebhooks = Migrator.make({})({
  loader: webhookMigrations,
  table: "krakstack_webhook_migrations",
});

// Receiver-only applications do not need endpoint, publication, or delivery tables.
export const webhookReceiverMigrations = Migrator.fromRecord({
  "1_webhook_receipts": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`CREATE TABLE webhook_receipts (
      receiver text NOT NULL, event_id text NOT NULL, body_hash text NOT NULL,
      completed_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (receiver, event_id)
    )`;
    yield* sql`CREATE INDEX webhook_receipts_completed ON webhook_receipts (completed_at)`;
  }),
});
const migrateOriginalReceiver = Migrator.make({})({
  loader: webhookReceiverMigrations,
  table: "krakstack_webhook_receiver_migrations",
});
const migrate = (receiver: boolean) =>
  Effect.gen(function* () {
    const sql = (yield* SqlClient.SqlClient).withoutTransforms();
    const { dialect, now } = yield* webhookSql(sql);
    if (dialect === "pg")
      return yield* receiver
        ? migrateOriginalReceiver
        : migrateOriginalWebhooks;
    const table = sql(
      receiver
        ? "krakstack_webhook_receiver_migrations"
        : "krakstack_webhook_migrations",
    );
    const id = receiver ? 2 : 3;
    const mysql = dialect === "mysql";
    const options = mysql
      ? sql`ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin`
      : sql``;
    const text = mysql ? sql`LONGTEXT` : sql`TEXT`;
    const run = Effect.gen(function* () {
      yield* sql`CREATE TABLE IF NOT EXISTS ${table} (migration_id INT PRIMARY KEY, name VARCHAR(255) NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`;
      if (
        (yield* sql`SELECT migration_id FROM ${table} WHERE migration_id=${id}`)
          .length
      )
        return [];
      if (receiver) {
        yield* sql`CREATE TABLE IF NOT EXISTS webhook_receipts (
        receiver VARCHAR(255) NOT NULL,event_id VARCHAR(255) NOT NULL,body_hash VARCHAR(64) NOT NULL,
        completed_at VARCHAR(32) NOT NULL DEFAULT (${now}), PRIMARY KEY(receiver,event_id)
        ${mysql ? sql`, INDEX webhook_receipts_completed(completed_at)` : sql``}) ${options}`;
        if (!mysql)
          yield* sql`CREATE INDEX IF NOT EXISTS webhook_receipts_completed ON webhook_receipts(completed_at)`;
      } else {
        yield* sql`CREATE TABLE IF NOT EXISTS webhooks (
        id VARCHAR(255) PRIMARY KEY NOT NULL,organization_id VARCHAR(255) NOT NULL,name TEXT,url TEXT NOT NULL,
        description ${text},headers ${text},events ${text},secret TEXT NOT NULL,enabled BOOLEAN NOT NULL DEFAULT true,
        created_at VARCHAR(32) NOT NULL DEFAULT (${now}),updated_at VARCHAR(32) NOT NULL DEFAULT (${now})
        ${mysql ? sql`, INDEX krakstack_webhook_organization(organization_id)` : sql``}) ${options}`;
        yield* sql`CREATE TABLE IF NOT EXISTS webhook_deliveries (
        id VARCHAR(255) PRIMARY KEY NOT NULL,webhook_id VARCHAR(255) NOT NULL,event_id VARCHAR(255),
        event TEXT NOT NULL,data ${text} NOT NULL DEFAULT ('{}'),status VARCHAR(16) NOT NULL DEFAULT 'pending',
        completed_at VARCHAR(32),retry_at VARCHAR(32) NOT NULL DEFAULT (${now}),retries INTEGER NOT NULL DEFAULT 0,
        created_at VARCHAR(32) NOT NULL DEFAULT (${now}),updated_at VARCHAR(32) NOT NULL DEFAULT (${now}),error TEXT,
        UNIQUE(webhook_id,event_id),FOREIGN KEY(webhook_id) REFERENCES webhooks(id) ON DELETE CASCADE
        ${mysql ? sql`, INDEX krakstack_webhook_pending(status,retry_at)` : sql``}) ${options}`;
        if (!mysql) {
          yield* sql`CREATE INDEX IF NOT EXISTS krakstack_webhook_organization ON webhooks(organization_id)`;
          yield* sql`CREATE INDEX IF NOT EXISTS krakstack_webhook_pending ON webhook_deliveries(status,retry_at)`;
        }
        yield* sql`CREATE TABLE IF NOT EXISTS webhook_publications (
        organization_id VARCHAR(255) NOT NULL,event_id VARCHAR(255) NOT NULL,event TEXT NOT NULL,data ${text} NOT NULL,
        PRIMARY KEY(organization_id,event_id)) ${options}`;
      }
      yield* sql`INSERT INTO ${table}(migration_id,name) VALUES (${id},'portable_webhooks') ${mysql ? sql`ON DUPLICATE KEY UPDATE name=name` : sql`ON CONFLICT DO NOTHING`}`;
      return [[id, "portable_webhooks"] as const];
    });
    return yield* mysql ? run : sql.withTransaction(run);
  });
export const migrateWebhooks = migrate(false);
export const migrateWebhookReceiver = migrate(true);
export const webhookMigrationsLayer = Layer.effectDiscard(migrateWebhooks);
export const webhookReceiverMigrationsLayer = Layer.effectDiscard(
  migrateWebhookReceiver,
);
