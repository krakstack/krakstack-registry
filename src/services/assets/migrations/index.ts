import { Effect } from "effect";
import { Migrator, SqlClient } from "effect/sql";

import initialMigration from "./0001_assets.js";
import chunksMigration from "./0002_chunks.js";
import uploadPublicationsMigration from "./0003_upload_publications.js";
import uploadIntentsMigration from "./0004_upload_intents.js";
import uploadFinalizationMigration from "./0005_upload_finalization.js";
import assetOriginalNameMigration from "./0006_asset_original_name.js";
import assetExtractionIdentityMigration from "./0007_asset_extraction_identity.js";
import portableAssets from "./0008_portable_assets.js";
import { assetSql, assetDialect, type AssetSqlOptions } from "../sql.js";

const legacy = {
  "1_assets": initialMigration,
  "2_chunks": chunksMigration,
  "3_upload_publications": uploadPublicationsMigration,
  "4_upload_intents": uploadIntentsMigration,
  "5_upload_finalization": uploadFinalizationMigration,
  "6_asset_original_name": assetOriginalNameMigration,
  "7_asset_extraction_identity": assetExtractionIdentityMigration,
};

// Keep one ordered source for both Effect Migrator and batch-only clients.
const migrations = [
  { id: 8, name: "portable_assets", statements: portableAssets },
];
const shared = Object.fromEntries(
  migrations.map(({ id, name, statements }) => [
    `${id}_${name}`,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql.batch(statements(sql, yield* assetDialect(sql)));
    }),
  ]),
);
// Preserve the original PostgreSQL loader when callers inspect it outside a SQL runtime.
export const assetMigrations = Effect.gen(function* () {
  const client = yield* Effect.serviceOption(SqlClient.SqlClient);
  const dialect =
    client._tag === "Some"
      ? yield* assetDialect(client.value).pipe(
          Effect.mapError(
            (cause) =>
              new Migrator.MigrationError({
                kind: "BadState",
                message: cause.message,
                cause,
              }),
          ),
        )
      : undefined;
  return yield* Migrator.fromRecord(
    dialect && dialect.name !== "pg" ? shared : { ...legacy, ...shared },
  );
});

// No schema dump is requested, so layer startup needs only the SQL client.
const runMigrations = Migrator.make({});

export const migrateAssetsWith = Effect.fn("Assets.migrate")(function* (
  options: AssetSqlOptions,
) {
  const sql = yield* SqlClient.SqlClient;
  const dialect = yield* assetSql(sql, options);
  // MySQL DDL implicitly commits. Record the migration last and keep DDL replayable.
  if (dialect.batchOnly || dialect.name === "mysql") {
    yield* sql`CREATE TABLE IF NOT EXISTS asset_migrations (
      migration_id INTEGER PRIMARY KEY, name VARCHAR(255) NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
    )`;
    const completed: Array<readonly [number, string]> = [];
    for (const { id, name, statements } of migrations) {
      if (
        (yield* sql`SELECT 1 FROM asset_migrations WHERE migration_id = ${id}`)
          .length
      )
        continue;
      yield* sql.batch([
        ...statements(sql, dialect),
        sql`INSERT INTO asset_migrations (migration_id,name) VALUES (${id},${name})
          ${dialect.name === "mysql" ? sql`ON DUPLICATE KEY UPDATE name = name` : sql`ON CONFLICT DO NOTHING`}`,
      ]);
      completed.push([id, name]);
    }
    return completed;
  }
  if (dialect.name === "sqlite")
    return yield* runMigrations({
      table: "asset_migrations",
      loader: assetMigrations,
    });
  return yield* sql.withTransaction(
    Effect.gen(function* () {
      yield* sql`SELECT pg_advisory_xact_lock(478341933)`;
      yield* sql`SET LOCAL search_path TO public`;
      // Create explicitly: a missing-ledger probe can abort an outer transaction.
      yield* sql`CREATE TABLE IF NOT EXISTS public.asset_migrations (
      migration_id integer PRIMARY KEY,
      created_at timestamptz NOT NULL DEFAULT now(),
      name text NOT NULL
    )`;
      return yield* runMigrations({
        table: "asset_migrations",
        loader: assetMigrations,
      });
    }),
  );
});

export const migrateAssets = migrateAssetsWith({});
