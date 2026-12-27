import { MysqlClient } from "@effect/sql-mysql2";
import { PgClient } from "@effect/sql-pg";
import { SqliteClient } from "@effect/sql-sqlite-wasm";
import {
  Assets,
  handleAssetTransfer,
  makeR2Storage,
  type AssetR2Bucket,
} from "@krak-stack/registry/assets";
import { type Config, Effect, Layer, Redacted, Schema } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";
import { persistenceContract } from "./persistence-contract";
import { runtimeContract } from "./runtime-contract";

const Database = Schema.Literals(["pg", "mysql", "sqlite"]).annotate({
  identifier: "WorkerTestDatabase",
});
const names = {
  transformQueryNames: (name: string) =>
    name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`),
  transformResultNames: (name: string) =>
    name.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()),
};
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
    const storage = { bucket: env.BUCKET, transferPath: "/transfer" };
    const layer = Assets.layerWithStorage(makeR2Storage(storage)).pipe(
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
        const upload = yield* handleAssetTransfer(
          storage,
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
