import { Config, Effect, Layer, Schema } from "effect";
import { MysqlClient } from "@effect/sql-mysql2";
import { PgClient } from "@effect/sql-pg";
import { SqlClient, Statement } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";
import type { SqlDialect } from "./sql/index.js";
import { sqlNames } from "./testing";

export const unsupportedClient = (dialect: "mssql" | "clickhouse") =>
  SqlClient.make({
    driver: "unreachable",
    compiler: Statement.makeCompiler({
      dialect,
      placeholder: () => "?",
      onIdentifier: (name) => name,
      onRecordUpdate: () => ["", []],
      onCustom: () => ["", []],
    }),
    acquirer: Effect.die("Unexpected database access"),
    spanAttributes: [],
  });

const Host = Schema.Literals(["bun", "node"]).annotate({
  identifier: "ServiceTestHost",
});
export const host = Schema.decodeUnknownSync(Host)(
  process.versions.bun ? "bun" : process.release.name,
);
const { SqliteClient } = await (
  {
    bun: () => import("@effect/sql-sqlite-bun"),
    node: () => import("@effect/sql-sqlite-node"),
  } satisfies Record<typeof Host.Type, () => Promise<unknown>>
)[host]();
type Database = Layer.Layer<SqlClient.SqlClient, SqlError | Config.ConfigError>;
const makeMemoryDatabase = (names?: typeof sqlNames): Database => {
  const sqlite: Database = SqliteClient.layer({
    ...names,
    filename: ":memory:",
  });
  return Layer.effectDiscard(
    SqlClient.SqlClient.use((sql) => sql`PRAGMA foreign_keys = ON`),
  ).pipe(Layer.provideMerge(sqlite));
};
export const memoryDatabase = makeMemoryDatabase();
const makeDatabases = (names?: typeof sqlNames) => {
  const transforms = names
    ? {
        transformQueryNames: Config.succeed(names.transformQueryNames),
        transformResultNames: Config.succeed(names.transformResultNames),
      }
    : {};
  const fixtures = {
    sqlite: {
      name: "SQLite",
      url: "",
      layer: names ? makeMemoryDatabase(names) : memoryDatabase,
    },
    pg: {
      name: "PostgreSQL",
      url: process.env.TEST_DATABASE_URL,
      layer: PgClient.layerConfig({
        ...transforms,
        transformJson: Config.succeed(false),
        url: Config.Redacted("TEST_DATABASE_URL"),
      }),
    },
    mysql: {
      name: "MySQL",
      url: process.env.TEST_MYSQL_URL,
      layer: MysqlClient.layerConfig({
        ...transforms,
        url: Config.Redacted("TEST_MYSQL_URL"),
      }),
    },
  } satisfies Record<
    SqlDialect,
    { name: string; url: string | undefined; layer: Database }
  >;
  return Object.entries(fixtures).map(
    ([dialect, { name, url, layer }]): {
      name: string;
      dialect: string;
      url: string;
      enabled: boolean;
      layer: Database;
    } => {
      const enabled = dialect === "sqlite" || Boolean(url);
      if (!enabled && process.env.SERVICES_REQUIRE_DATABASES === "1")
        throw new Error(
          `Missing ${name} fixture: set TEST_DATABASE_URL and TEST_MYSQL_URL for the service matrix`,
        );
      return { dialect, name, url: url ?? "", enabled, layer };
    },
  );
};
export const databases = makeDatabases();
export const transformedDatabases = makeDatabases(sqlNames);
