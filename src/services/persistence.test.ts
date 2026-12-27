import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import { Reactivity } from "effect/reactivity";
import { SqlClient } from "effect/sql";
import { SqlCapabilities } from "@krak-stack/registry/sql";
import { migrateEvents } from "@krak-stack/registry/events/migrations";
import { EventsReporting } from "@krak-stack/registry/events/reporting";
import { Webhooks, WebhooksReceiver } from "@krak-stack/registry/webhooks";
import {
  migrateWebhooks,
  migrateWebhookReceiver,
} from "@krak-stack/registry/webhooks/migrations";
import { databases, host, unsupportedClient } from "./test-databases";
import { persistenceContract } from "./persistence-contract";
import { runtimeContract } from "./runtime-contract";

it.effect(`registry service adapters on ${host}`, () =>
  runtimeContract.pipe(Effect.map((result) => expect(result).toBe(true))),
);

for (const dialect of ["mssql", "clickhouse"] as const) {
  it.effect(`Events and Webhooks reject ${dialect} before SQL`, () =>
    Effect.gen(function* () {
      const sql = yield* unsupportedClient(dialect);
      expect(yield* Effect.flip(SqlCapabilities.make(sql))).toMatchObject({
        _tag: "UnsupportedSqlDialect",
        dialect,
      });
      yield* Effect.gen(function* () {
        expect((yield* Effect.flip(migrateEvents))._tag).toBe(
          "EventsConfigurationError",
        );
        expect(
          (yield* Effect.flip(EventsReporting.make({ serviceName: "test" })))
            ._tag,
        ).toBe("EventsConfigurationError");
        expect((yield* Effect.flip(migrateWebhooks))._tag).toBe("WebhookError");
        expect((yield* Effect.flip(migrateWebhookReceiver))._tag).toBe(
          "WebhookError",
        );
        expect((yield* Effect.flip(Webhooks.make))._tag).toBe("WebhookError");
        expect((yield* Effect.flip(WebhooksReceiver.make))._tag).toBe(
          "WebhookError",
        );
      }).pipe(Effect.provideService(SqlClient.SqlClient, sql));
    }).pipe(Effect.provide(Reactivity.layer)),
  );
}

for (const { name, enabled, layer } of databases) {
  it.effect.skipIf(!enabled)(
    `Events and Webhooks on ${host} with ${name}`,
    () =>
      persistenceContract.pipe(
        Effect.provide(layer),
        TestClock.withLive,
        Effect.map((result) => {
          expect(result).toEqual({
            rollback: true,
            tracking: true,
            publication: true,
            statistics: true,
            scoped: true,
            receipt: true,
            deletion: true,
          });
        }),
      ),
  );
}
