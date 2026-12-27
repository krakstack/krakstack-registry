import { Config, Effect, Layer, Schema } from "effect";
import { MysqlClient } from "@effect/sql-mysql2";
import { PgClient } from "@effect/sql-pg";
import { SqlClient, Statement } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";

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
export const { SqliteClient } = await (
  {
    bun: () => import("@effect/sql-sqlite-bun"),
    node: () => import("@effect/sql-sqlite-node"),
  } satisfies Record<typeof Host.Type, () => Promise<unknown>>
)[host]();
type Database = Layer.Layer<SqlClient.SqlClient, SqlError | Config.ConfigError>;
export const memoryDatabase: Database = SqliteClient.layer({
  filename: ":memory:",
});
const fixtures = {
  sqlite: { name: "SQLite", url: "", layer: memoryDatabase },
  pg: {
    name: "PostgreSQL",
    url: process.env.TEST_DATABASE_URL,
    layer: PgClient.layerConfig({ url: Config.Redacted("TEST_DATABASE_URL") }),
  },
  mysql: {
    name: "MySQL",
    url: process.env.TEST_MYSQL_URL,
    layer: MysqlClient.layerConfig({ url: Config.Redacted("TEST_MYSQL_URL") }),
  },
} satisfies Record<
  "sqlite" | "pg" | "mysql",
  { name: string; url: string | undefined; layer: Database }
>;
export const databases = Object.entries(fixtures).map(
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
