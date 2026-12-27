import { Effect, Schema } from "effect";
import type { SqlClient } from "effect/sql";
import { SqlCapabilities } from "../sql/index.js";
import { runSqlMigrations } from "../sql/migrations.js";

export class EventsConfigurationError extends Schema.TaggedError<
  EventsConfigurationError,
  { readonly brand: unique symbol }
>()("EventsConfigurationError", { message: Schema.String }) {}
export const eventsSql = (sql: SqlClient.SqlClient) =>
  SqlCapabilities.make(sql).pipe(
    Effect.mapError(
      () =>
        new EventsConfigurationError({
          message: "Events supports PostgreSQL, MySQL and SQLite",
        }),
    ),
  );
export const eventsDialect = (sql: SqlClient.SqlClient) =>
  eventsSql(sql).pipe(Effect.map((db) => db.name));

// MySQL commits DDL implicitly. Only record success after all replayable DDL.
export const migrateMysql = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
) {
  return yield* runSqlMigrations(
    sql,
    yield* eventsSql(sql),
    "events_migrations",
    [
      {
        id: 2,
        name: "events_mysql",
        statements: [
          sql`CREATE TABLE IF NOT EXISTS events (
    service_name VARCHAR(191) NOT NULL, source VARCHAR(7) NOT NULL CHECK (source IN ('browser','server')),
    event_id VARCHAR(255) NOT NULL, event_name TEXT NOT NULL, event_type TEXT NOT NULL,
    occurred_at DOUBLE NOT NULL, received_at DOUBLE NOT NULL, organization_id VARCHAR(255),
    user_id TEXT, session_id VARCHAR(255), anonymous_id VARCHAR(255), payload_json LONGTEXT NOT NULL,
    PRIMARY KEY(service_name,source,event_id),
    INDEX events_organization_time(service_name,organization_id,occurred_at),
    INDEX events_visitor_time(service_name,anonymous_id,received_at DESC,event_id DESC),
    INDEX events_session_time(service_name,session_id,occurred_at,event_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin`,
          sql`CREATE TABLE IF NOT EXISTS events_visitor_locks (slot INT PRIMARY KEY) ENGINE=InnoDB`,
        ],
      },
    ],
  );
});
