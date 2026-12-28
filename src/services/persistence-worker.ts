import { MysqlClient } from "@effect/sql-mysql2";
import { PgClient } from "@effect/sql-pg";
import { SqliteClient } from "@effect/sql-sqlite-wasm";
import { Assets } from "@krak-stack/registry/assets";
import { assetUploadScanWorkflowLayer } from "@krak-stack/registry/assets/workflows";
import { WorkflowEngine } from "effect/workflow";
import { S3FileStorage } from "@krak-stack/registry/file-storage/s3";
import { testS3Config } from "./assets/test-s3";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { type Config, Effect, Layer, Redacted, Schema } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";
import { persistenceContract } from "./persistence-contract";
import { runtimeContract } from "./runtime-contract";
import { sqlNames as names } from "./testing";

const Database = Schema.Literals(["pg", "mysql", "sqlite"]).annotate({
  identifier: "WorkerTestDatabase",
});
export default {
  fetch(_request: Request, env: { DATABASE: string; URL: string }) {
    const dialect = Schema.decodeUnknownSync(Database)(env.DATABASE);
    const database: Layer.Layer<
      SqlClient.SqlClient,
      SqlError | Config.ConfigError
    > = (
      {
        pg: () =>
          PgClient.layer({
            ...names,
            url: Redacted.make(env.URL),
            transformJson: false,
          }),
        mysql: () => {
          const url = Schema.decodeSync(Schema.URLFromString)(env.URL);
          url.searchParams.set("disableEval", "true");
          return MysqlClient.layer({ ...names, url: Redacted.make(url.href) });
        },
        sqlite: () => SqliteClient.layerMemory(names),
      } satisfies Record<
        typeof Database.Type,
        () => Layer.Layer<never, unknown>
      >
    )[dialect]();
    const layer = Assets.layer().pipe(
      Layer.provide(S3FileStorage.layer(testS3Config)),
      Layer.provideMerge(database),
    );
    return Effect.runPromise(
      Effect.gen(function* () {
        const assets = yield* Assets;
        const actor = {
          organizationId: crypto.randomUUID(),
          createdBy: "worker",
        };
        const sql = yield* SqlClient.SqlClient;
        yield* Effect.addFinalizer(() =>
          Effect.gen(function* () {
            yield* sql`DELETE FROM asset_upload_intents WHERE organization_id=${actor.organizationId}`;
            yield* sql`DELETE FROM asset_upload_publications WHERE organization_id=${actor.organizationId}`;
            yield* sql`DELETE FROM assets WHERE organization_id=${actor.organizationId}`;
          }).pipe(Effect.orDie),
        );
        const result = yield* persistenceContract;
        const payload = {
          name: "hello.txt",
          mimeType: "text/plain",
          byteSize: 5,
          checksum:
            "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
        };
        const { uploadUrl, uploadToken } = yield* assets.beginUpload({
          ...actor,
          payload,
        });
        const upload = yield* HttpClient.execute(
          HttpClientRequest.put(uploadUrl).pipe(
            HttpClientRequest.bodyText("hello", "text/plain"),
          ),
        );
        const publish = assets.validateAndPublishUpload(
          { ...actor, uploadToken },
          { assetId: uploadToken, payload },
          "worker",
        );
        const published = yield* publish;
        const hidden = yield* assets.list({
          organizationId: actor.organizationId + "-other",
        });
        yield* assets.remove({ ...actor, assetId: uploadToken });
        const replay = yield* publish;
        return Response.json({
          ...result,
          runtime: yield* runtimeContract,
          assets:
            upload.status === 200 &&
            published.status === "published" &&
            hidden.length === 0 &&
            replay.status === "published" &&
            (yield* assets.list(actor)).length === 0,
        });
      }).pipe(
        Effect.scoped,
        Effect.provide(
          assetUploadScanWorkflowLayer.pipe(
            Layer.provideMerge(layer),
            Layer.provideMerge(WorkflowEngine.layerMemory),
            Layer.merge(FetchHttpClient.layer),
          ),
        ),
      ),
    );
  },
};
