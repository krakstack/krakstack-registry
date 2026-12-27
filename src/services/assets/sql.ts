import { Data, Effect } from "effect";
import type { SqlClient, Statement } from "effect/sql";

export class UnsupportedAssetDialect extends Data.TaggedError(
  "UnsupportedAssetDialect",
)<{
  dialect: Statement.Dialect;
}> {
  override get message() {
    return `Assets does not support the ${this.dialect} SQL dialect`;
  }
}

export const assetDialect = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
) {
  return yield* sql.onDialect({
    mssql: () => Effect.fail(new UnsupportedAssetDialect({ dialect: "mssql" })),
    clickhouse: () =>
      Effect.fail(new UnsupportedAssetDialect({ dialect: "clickhouse" })),
    sqlite: () =>
      Effect.succeed({
        name: "sqlite" as const,
        rowFormat: "text" as const,
        returning: true,
        lock: "writer" as const,
        mime: sql`substr(mime_type, 1, instr(mime_type || ';', ';') - 1)`,
        position: sql`instr`,
        timestamp: sql`strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
        expiryClock: sql`unixepoch()`,
      }),
    mysql: () =>
      Effect.succeed({
        name: "mysql" as const,
        rowFormat: "text" as const,
        returning: false,
        lock: "row" as const,
        mime: sql`substring_index(mime_type, ';', 1)`,
        position: sql`instr`,
        timestamp: sql`concat(replace(utc_timestamp(3), ' ', 'T'), 'Z')`,
        expiryClock: sql`unix_timestamp()`,
      }),
    pg: () =>
      Effect.succeed({
        name: "pg" as const,
        rowFormat: "native" as const,
        returning: true,
        lock: "advisory" as const,
        mime: sql`split_part(mime_type, ';', 1)`,
        position: sql`strpos`,
        timestamp: sql`now()`,
        expiryClock: sql`now()`,
      }),
  });
});

export type AssetDialect = Effect.Success<ReturnType<typeof assetDialect>>;

export interface AssetSqlOptions {
  /** Select atomic-batch only for SQLite drivers that atomically commit sql.batch and lack BEGIN. */
  readonly sqliteTransactions?: "interactive" | "atomic-batch";
}

export const assetSql = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  options: AssetSqlOptions,
) {
  const dialect = yield* assetDialect(sql);
  const batchOnly =
    dialect.name === "sqlite" && options.sqliteTransactions === "atomic-batch";
  return {
    ...dialect,
    batchOnly,
    batch: (statements: Parameters<typeof sql.batch>[0]) =>
      batchOnly
        ? sql.batch(statements)
        : sql.withTransaction(sql.batch(statements)),
  };
});
