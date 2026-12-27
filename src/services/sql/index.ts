import { Data, Effect, Schema } from "effect";
import type { SqlClient, Statement } from "effect/sql";

export type SqlDialect = "pg" | "mysql" | "sqlite";
export interface SqlOptions {
  /** Only for SQLite clients that atomically commit batch and lack BEGIN. */
  readonly sqliteTransactions?: "interactive" | "atomic-batch";
}
export class UnsupportedSqlDialect extends Data.TaggedError(
  "UnsupportedSqlDialect",
)<{
  dialect: Statement.Dialect;
}> {}

export const sqlDialect = (sql: SqlClient.SqlClient) =>
  sql.onDialect({
    pg: () => Effect.succeed("pg" as const),
    mysql: () => Effect.succeed("mysql" as const),
    sqlite: () => Effect.succeed("sqlite" as const),
    mssql: () => Effect.fail(new UnsupportedSqlDialect({ dialect: "mssql" })),
    clickhouse: () =>
      Effect.fail(new UnsupportedSqlDialect({ dialect: "clickhouse" })),
  });

const make = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  options: SqlOptions = {},
) {
  const name = yield* sqlDialect(sql);
  const batchOnly =
    name === "sqlite" && options.sqliteTransactions === "atomic-batch";
  const native = name === "pg";
  const now = {
    pg: sql`now()`,
    mysql: sql`concat(replace(utc_timestamp(3),' ','T'),'Z')`,
    sqlite: sql`strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
  }[name];
  const time = (milliseconds: number) =>
    ({
      pg: () => sql`now() + ${milliseconds} * interval '1 millisecond'`,
      sqlite: () =>
        sql`strftime('%Y-%m-%dT%H:%M:%fZ','now',${`${milliseconds / 1000} seconds`})`,
      mysql: () =>
        sql`concat(replace(timestampadd(microsecond,${milliseconds * 1000},utc_timestamp(3)), ' ', 'T'), 'Z')`,
    })[name]();
  // Use only for single-row inserts where every unique key identifies a replay.
  const insertOnce = (statement: Statement.Statement<unknown>) =>
    name === "mysql"
      ? statement.pipe(
          Effect.as(true),
          Effect.catchIf(
            (error) => error.reason._tag === "UniqueViolation",
            () => Effect.succeed(false),
          ),
        )
      : sql`${statement} ON CONFLICT DO NOTHING RETURNING 1`.pipe(
          Effect.map((rows) => rows.length > 0),
        );
  return {
    name,
    now,
    time,
    insertOnce,
    batchOnly,
    rowFormat: native ? ("native" as const) : ("text" as const),
    returning: name !== "mysql",
    lock: ({ pg: "advisory", mysql: "row", sqlite: "writer" } as const)[name],
    position: native ? sql`strpos` : sql`instr`,
    expiryClock: {
      pg: now,
      sqlite: sql`unixepoch()`,
      mysql: sql`unix_timestamp()`,
    }[name],
    boolean: native ? Schema.Boolean : Schema.BooleanFromBit,
    date: native ? Schema.Date : Schema.DateFromString,
    json: <S extends Schema.Top>(schema: S) =>
      native ? schema : Schema.fromJsonString(schema),
    batch: (statements: Parameters<typeof sql.batch>[0]) =>
      batchOnly
        ? sql.batch(statements)
        : sql.withTransaction(sql.batch(statements)),
  };
});

export type SqlCapabilities = Effect.Success<ReturnType<typeof make>>;
export const SqlCapabilities = { make };
