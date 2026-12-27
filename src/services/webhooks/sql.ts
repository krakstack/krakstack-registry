import { Effect } from "effect";
import type { SqlClient, Statement } from "effect/sql";
import {
  TextWebhook,
  TextWebhookDelivery,
  Webhook,
  WebhookDelivery,
  WebhookError,
} from "./schema";

export const webhookSql = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
) {
  const unsupported = () =>
    Effect.fail(
      new WebhookError({
        message: "Webhooks requires PostgreSQL, MySQL or SQLite",
      }),
    );
  const dialect = yield* sql.onDialect({
    pg: () => Effect.succeed("pg" as const),
    mysql: () => Effect.succeed("mysql" as const),
    sqlite: () => Effect.succeed("sqlite" as const),
    mssql: unsupported,
    clickhouse: unsupported,
  });
  const time = (milliseconds: number) =>
    ({
      pg: () => sql`now() + ${milliseconds} * interval '1 millisecond'`,
      sqlite: () =>
        sql`strftime('%Y-%m-%dT%H:%M:%fZ','now',${`${milliseconds / 1000} seconds`})`,
      mysql: () =>
        sql`concat(replace(timestampadd(microsecond,${milliseconds * 1000},utc_timestamp(3)), ' ', 'T'), 'Z')`,
    })[dialect]();
  const insertOnce = (statement: Statement.Statement<unknown>) =>
    dialect === "mysql"
      ? statement.pipe(
          Effect.as(true),
          Effect.catchIf(
            (error) => error.reason._tag === "UniqueViolation",
            () => Effect.succeed(false),
          ),
        )
      : sql`${statement} ON CONFLICT DO NOTHING RETURNING event_id`.pipe(
          Effect.map((rows) => rows.length > 0),
        );
  const now = {
    pg: sql`now()`,
    mysql: sql`concat(replace(utc_timestamp(3),' ','T'),'Z')`,
    sqlite: sql`strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
  }[dialect];
  return {
    dialect,
    time,
    now,
    insertOnce,
    endpoint: dialect === "pg" ? Webhook : TextWebhook,
    delivery: dialect === "pg" ? WebhookDelivery : TextWebhookDelivery,
  };
});
