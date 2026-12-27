import { Effect, Schema } from "effect";
import type { SqlClient } from "effect/sql";

export class EventsConfigurationError extends Schema.TaggedError<
  EventsConfigurationError,
  { readonly brand: unique symbol }
>()("EventsConfigurationError", { message: Schema.String }) {}
export const eventsDialect = (sql: SqlClient.SqlClient) => {
  const unsupported = () =>
    Effect.fail(
      new EventsConfigurationError({
        message: "Events supports PostgreSQL, MySQL and SQLite",
      }),
    );
  return sql.onDialect({
    pg: () => Effect.succeed("pg" as const),
    sqlite: () => Effect.succeed("sqlite" as const),
    mysql: () => Effect.succeed("mysql" as const),
    mssql: unsupported,
    clickhouse: unsupported,
  });
};

// MySQL commits DDL implicitly. Only record success after all replayable DDL.
export const migrateMysql = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
) {
  yield* sql`CREATE TABLE IF NOT EXISTS events_migrations (migration_id INT PRIMARY KEY, name VARCHAR(255) NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`;
  if (
    (yield* sql`SELECT migration_id FROM events_migrations WHERE migration_id=2`)
      .length
  )
    return [];
  yield* sql`CREATE TABLE IF NOT EXISTS events (
    service_name VARCHAR(191) NOT NULL, source VARCHAR(7) NOT NULL CHECK (source IN ('browser','server')),
    event_id VARCHAR(255) NOT NULL, event_name TEXT NOT NULL, event_type TEXT NOT NULL,
    occurred_at DOUBLE NOT NULL, received_at DOUBLE NOT NULL, organization_id VARCHAR(255),
    user_id TEXT, session_id VARCHAR(255), anonymous_id VARCHAR(255), payload_json LONGTEXT NOT NULL,
    PRIMARY KEY(service_name,source,event_id),
    INDEX events_organization_time(service_name,organization_id,occurred_at),
    INDEX events_visitor_time(service_name,anonymous_id,received_at DESC,event_id DESC),
    INDEX events_session_time(service_name,session_id,occurred_at,event_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin`;
  yield* sql`CREATE TABLE IF NOT EXISTS events_visitor_locks (slot INT PRIMARY KEY) ENGINE=InnoDB`;
  yield* sql`INSERT INTO events_migrations(migration_id,name) VALUES (2,'events_mysql') ON DUPLICATE KEY UPDATE name=name`;
  return [[2, "events_mysql"] as const];
});
