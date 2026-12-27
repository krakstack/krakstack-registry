import { Effect } from "effect";
import type { SqlClient } from "effect/sql";
import { SqlCapabilities } from "../sql/index.js";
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
  const db = yield* SqlCapabilities.make(sql).pipe(
    Effect.mapError(
      () =>
        new WebhookError({
          message: "Webhooks requires PostgreSQL, MySQL or SQLite",
        }),
    ),
  );
  return {
    ...db,
    dialect: db.name,
    endpoint: db.rowFormat === "native" ? Webhook : TextWebhook,
    delivery: db.rowFormat === "native" ? WebhookDelivery : TextWebhookDelivery,
  };
});
