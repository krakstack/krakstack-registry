import { MysqlClient } from "@effect/sql-mysql2";
import { PgClient } from "@effect/sql-pg";
import { SqliteClient } from "@effect/sql-sqlite-wasm";
import {
  Assets,
  AssetStorage,
  type AssetR2Bucket,
} from "@krak-stack/registry/assets/bound";
import { layerR2 } from "@krak-stack/registry/object-storage/r2";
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
  fetch(
    request: Request,
    env: { DATABASE: string; URL: string; BUCKET: AssetR2Bucket },
  ) {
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
    // Exercise the same Effect operations a host binding supplies, backed by
    // real worker storage. The separate D1 fixture tests the native stream API.
    const files = AssetStorage.layerFromStorage({
      bucketId: "worker-files",
      transferPath: "/transfer",
    }).pipe(Layer.provide(layerR2(env.BUCKET)));
    const layer = Assets.layerWithStorage(AssetStorage).pipe(
      Layer.provideMerge(files),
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
            yield* sql`DELETE FROM asset_transfers WHERE object_key LIKE ${`scan-staging/organizations/${actor.organizationId}/%`}`;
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
        const storage = yield* AssetStorage;
        const upload = yield* storage.handleTransfer(
          new Request(new URL(uploadUrl, request.url), {
            method: "PUT",
            body: "hello",
            headers: { "content-type": "text/plain", "content-length": "5" },
          }),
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
            upload.status === 204 &&
            published.status === "published" &&
            hidden.length === 0 &&
            replay.status === "published" &&
            (yield* assets.list(actor)).length === 0,
        });
      }).pipe(Effect.scoped, Effect.provide(layer)),
    );
  },
};
