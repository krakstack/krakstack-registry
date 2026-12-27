import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { Reactivity } from "effect/reactivity";
import { SqlClient } from "effect/sql";
import { unsupportedClient } from "../test-databases";
import { Assets, makeR2Storage } from "./index.js";

describe("Assets dialect validation", () => {
  for (const dialect of ["mssql", "clickhouse"] as const) {
    for (const migrate of [true, false]) {
      it.effect(
        `rejects ${dialect} before acquiring a connection (migrate=${migrate})`,
        () =>
          Effect.gen(function* () {
            const sql = yield* unsupportedClient(dialect);
            const unreachable = () =>
              Promise.reject(new Error("Unexpected bucket access"));
            const storage = makeR2Storage({
              bucket: {
                get: unreachable,
                head: unreachable,
                put: unreachable,
                delete: unreachable,
              },
              transferPath: "/transfer",
            });
            const error = yield* Layer.build(
              Assets.layerWithStorage(storage, { migrate }),
            ).pipe(
              Effect.provideService(SqlClient.SqlClient, sql),
              Effect.flip,
            );
            expect(error).toMatchObject({
              _tag: "UnsupportedAssetDialect",
              dialect,
            });
          }).pipe(Effect.provide(Reactivity.layer)),
      );
    }
  }
});
