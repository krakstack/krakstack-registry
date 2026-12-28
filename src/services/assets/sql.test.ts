import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { Reactivity } from "effect/reactivity";
import { SqlClient } from "effect/sql";
import { unsupportedClient } from "../test-databases";
import { testS3Config } from "./test-s3.js";
import { S3FileStorage } from "../file-storage/s3.js";
import { Assets } from "./index.js";
import { assetUploadMaxBytes } from "./api.schema.js";

it.effect("rejects invalid upload limits before running migrations", () =>
  Effect.gen(function* () {
    const sql = yield* unsupportedClient("mssql");
    for (const partSize of [
      0,
      5 * 1024 * 1024 - 1,
      16 * 1024 * 1024 + 1,
      6 * 1024 * 1024 + 0.5,
    ]) {
      const error = yield* Layer.build(
        Assets.layer({ mode: "direct", partSize }),
      ).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.flip);
      expect(error).toMatchObject({ _tag: "SchemaError" });
    }
    for (const maxUploadBytes of [0, 1.5, assetUploadMaxBytes + 1]) {
      const error = yield* Layer.build(Assets.layer({ maxUploadBytes })).pipe(
        Effect.provideService(SqlClient.SqlClient, sql),
        Effect.flip,
      );
      expect(error).toMatchObject({ _tag: "SchemaError" });
    }
  }).pipe(
    Effect.provide(
      Layer.merge(Reactivity.layer, S3FileStorage.layer(testS3Config)),
    ),
  ),
);

it.effect("rejects invalid endpoints without disclosing credentials", () =>
  Effect.gen(function* () {
    const error = yield* Layer.build(
      S3FileStorage.layer({ ...testS3Config, endpoint: "file:///private" }),
    ).pipe(Effect.flip);
    expect(error).toMatchObject({
      _tag: "FileStorageError",
      message: "Invalid S3 configuration",
    });
    expect(JSON.stringify(error)).not.toContain(testS3Config.secretAccessKey);
  }),
);

describe("Assets dialect validation", () => {
  for (const dialect of ["mssql", "clickhouse"] as const) {
    for (const migrate of [true, false]) {
      it.effect(
        `rejects ${dialect} before acquiring a connection (migrate=${migrate})`,
        () =>
          Effect.gen(function* () {
            const sql = yield* unsupportedClient(dialect);
            const error = yield* Layer.build(
              Assets.layer({ migrate }).pipe(
                Layer.provide(S3FileStorage.layer(testS3Config)),
              ),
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
