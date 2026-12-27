import { MysqlClient } from "@effect/sql-mysql2";
import { PgClient } from "@effect/sql-pg";
import { describe, expect, it } from "@effect/vitest";
import { Config, Effect, Layer } from "effect";
import { host, SqliteClient } from "../test-databases";
import { TestClock } from "effect/testing";
import { WorkflowEngine } from "effect/workflow";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";
import {
  AssetProcessing,
  Assets,
  handleAssetTransfer,
  makeR2Storage,
  type AssetR2Bucket,
} from "./index.js";
import { migrateAssets } from "./migrations/index.js";
import { ProcessAssetDocumentV2 } from "./workflow.js";
import type { AssetDialect } from "./sql.js";

const names = {
  transformQueryNames: (name: string) =>
    name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`),
  transformResultNames: (name: string) =>
    name.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()),
};
const transforms = {
  transformQueryNames: Config.succeed(names.transformQueryNames),
  transformResultNames: Config.succeed(names.transformResultNames),
};
const sqlite: Layer.Layer<SqlClient.SqlClient, SqlError> = SqliteClient.layer({
  ...names,
  filename: ":memory:",
});
const databases = {
  sqlite: {
    name: "SQLite",
    enabled: true,
    layer: Layer.effectDiscard(
      SqlClient.SqlClient.use((sql) => sql`PRAGMA foreign_keys = ON`),
    ).pipe(Layer.provideMerge(sqlite)),
  },
  mysql: {
    name: "MySQL",
    enabled: Boolean(process.env.TEST_MYSQL_URL),
    layer: MysqlClient.layerConfig({
      ...transforms,
      url: Config.Redacted("TEST_MYSQL_URL"),
    }),
  },
  pg: {
    name: "PostgreSQL",
    enabled: Boolean(process.env.TEST_DATABASE_URL),
    layer: PgClient.layerConfig({
      ...transforms,
      url: Config.Redacted("TEST_DATABASE_URL"),
      transformJson: Config.succeed(false),
    }),
  },
} satisfies Record<
  AssetDialect["name"],
  {
    name: string;
    enabled: boolean;
    layer: Layer.Layer<SqlClient.SqlClient, unknown>;
  }
>;

const payload = {
  name: "Hello.txt",
  mimeType: "text/plain",
  byteSize: 5,
  checksum: "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
};
const actor = {
  organizationId: `assets-${crypto.randomUUID()}`,
  createdBy: "owner",
};
const cleanup = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`DELETE FROM asset_transfers WHERE object_key LIKE ${`organizations/${actor.organizationId}/%`} OR object_key LIKE ${`scan-staging/organizations/${actor.organizationId}/%`}`;
  yield* sql`DELETE FROM asset_upload_intents WHERE organization_id = ${actor.organizationId}`;
  yield* sql`DELETE FROM asset_upload_publications WHERE organization_id = ${actor.organizationId}`;
  yield* sql`DELETE FROM assets WHERE organization_id = ${actor.organizationId}`;
}).pipe(Effect.orDie);
const makeBucket = () => {
  const objects = new Map<string, Uint8Array>();
  return {
    get: async (key) => {
      const bytes = objects.get(key);
      return bytes ? { body: new Response(new Uint8Array(bytes)).body! } : null;
    },
    head: async (key) => objects.get(key) ?? null,
    put: async (key, value, options) => {
      if (options.onlyIf && objects.has(key)) return null;
      objects.set(
        key,
        value instanceof Uint8Array
          ? value.slice()
          : new Uint8Array(await new Response(value).arrayBuffer()),
      );
      return {};
    },
    delete: async (key) => {
      objects.delete(key);
    },
  } satisfies AssetR2Bucket;
};
const put = (url: string, size = 5) =>
  new Request(new URL(url, "https://example.com"), {
    method: "PUT",
    headers: {
      "content-type": payload.mimeType,
      "content-length": String(size),
    },
    body: "hello",
  });
const get = (url: string) => new Request(new URL(url, "https://example.com"));

for (const { name, layer, enabled } of Object.values(databases)) {
  const database: Layer.Layer<
    SqlClient.SqlClient,
    Layer.Error<typeof layer>
  > = layer;
  describe.skipIf(!enabled)(
    `Assets on ${host} with ${name} and native object storage`,
    () => {
      it.effect(
        "scopes transfers and receipts, rejects stale replacements and preserves a deleted receipt",
        () => {
          const options = { bucket: makeBucket(), transferPath: "/transfer" };
          const transfer = (request: Request) =>
            handleAssetTransfer(options, request);
          return Effect.gen(function* () {
            const assets = yield* Assets;
            expect(yield* migrateAssets).toEqual([]);
            const upload = yield* assets.beginUpload({ ...actor, payload });
            const key = { ...actor, uploadToken: upload.uploadToken };
            expect(yield* assets.getUploadIntent(key)).toEqual(payload);
            expect(
              yield* Effect.flip(
                assets.getUploadIntent({ ...key, createdBy: "other" }),
              ),
            ).toMatchObject({ _tag: "AssetUploadInvalid" });
            expect((yield* transfer(get(upload.uploadUrl))).status).toBe(404);
            expect((yield* transfer(put(upload.uploadUrl, 6))).status).toBe(
              400,
            );
            expect((yield* transfer(put(upload.uploadUrl))).status).toBe(204);
            expect((yield* transfer(put(upload.uploadUrl))).status).toBe(404);
            const assetId = upload.uploadToken;
            const scope = { organizationId: actor.organizationId, assetId };
            const publish = assets.validateAndPublishUpload(
              key,
              { payload, assetId },
              "first",
            );
            expect((yield* publish).status).toBe("published");
            expect(
              (yield* assets.validateAndPublishUpload(
                key,
                { payload, assetId },
                "other",
              )).status,
            ).toBe("invalid");
            yield* assets.deleteStagedUpload(key);
            yield* assets.rename({ ...scope, name: "changed.txt" });
            const result = yield* assets.query({
              ...scope,
              search: "CHANGED",
              kind: "document",
            });
            expect(result.stats).toEqual({
              assetCount: 1,
              storageUsedBytes: 5,
            });
            expect(result.items[0]).toMatchObject({
              name: "changed.txt",
              metadata: {},
              createdAt: expect.any(Date),
            });
            expect(yield* assets.list({ organizationId: "other" })).toEqual([]);
            expect(
              yield* Effect.flip(
                assets.download({ ...scope, organizationId: "other" }),
              ),
            ).toMatchObject({ _tag: "AssetNotFound" });
            const replacement = { ...payload, assetId };
            for (const id of ["second", "stale"]) {
              const next = yield* assets.beginUpload({
                ...actor,
                payload: replacement,
              });
              yield* transfer(put(next.uploadUrl));
              const status = yield* assets.validateAndPublishUpload(
                { ...actor, uploadToken: next.uploadToken },
                {
                  payload: replacement,
                  assetId,
                  previousObjectKey: result.items[0]!.objectKey,
                },
                id,
              );
              expect(status.status).toBe(
                id === "second" ? "published" : "invalid",
              );
            }
            const download = yield* assets.download(scope);
            const response = yield* transfer(get(download.url));
            expect(yield* Effect.promise(() => response.text())).toBe("hello");
            yield* TestClock.adjust("16 minutes");
            expect((yield* transfer(get(download.url))).status).toBe(404);
            if (name === "SQLite") {
              const sql = yield* SqlClient.SqlClient;
              yield* sql`CREATE TABLE links (asset_id TEXT REFERENCES assets(id) ON DELETE RESTRICT)`;
              yield* sql`INSERT INTO links VALUES (${assetId})`;
              expect(yield* Effect.flip(assets.remove(scope))).toMatchObject({
                _tag: "AssetInUse",
              });
              yield* sql`DELETE FROM links`;
            }
            yield* assets.remove(scope);
            // Successful publication survives both asset deletion and intent expiry.
            const sql = yield* SqlClient.SqlClient;
            yield* sql`DELETE FROM asset_upload_intents WHERE organization_id=${actor.organizationId} AND upload_token=${assetId}`;
            expect((yield* publish).status).toBe("published");
            expect(yield* assets.list(scope)).toEqual([]);
          }).pipe(
            Effect.ensuring(cleanup),
            Effect.provide(
              Assets.layerWithStorage(makeR2Storage(options)).pipe(
                Layer.provideMerge(database),
              ),
            ),
          );
        },
      );

      it.effect(
        "completes a direct upload and replacement under the same scoped ID",
        () => {
          const options = { bucket: makeBucket(), transferPath: "/transfer" };
          return Effect.gen(function* () {
            const assets = yield* Assets;
            const complete = Effect.fnUntraced(function* (assetId?: string) {
              const file = { ...payload, assetId };
              const upload = yield* assets.createUpload({
                ...actor,
                payload: file,
              });
              yield* handleAssetTransfer(options, put(upload.uploadUrl));
              const request = {
                ...actor,
                payload: { ...file, uploadToken: upload.uploadToken },
              };
              const completed = yield* assets.completeUpload(request);
              expect(
                yield* Effect.flip(
                  assets.completeUpload({
                    ...request,
                    payload: { ...request.payload, byteSize: 6 },
                  }),
                ),
              ).toMatchObject({ _tag: "AssetUploadInvalid" });
              expect(
                yield* Effect.promise(() =>
                  options.bucket.head(completed.objectKey),
                ),
              ).not.toBeNull();
              return completed;
            });
            const initial = yield* complete();
            const replacement = yield* complete(initial.id);
            expect(replacement.id).toBe(initial.id);
            expect(replacement.objectKey).not.toBe(initial.objectKey);
            expect(
              yield* Effect.promise(() =>
                options.bucket.head(initial.objectKey),
              ),
            ).toBeNull();
          }).pipe(
            Effect.ensuring(cleanup),
            Effect.provide(
              Assets.layerWithStorage(makeR2Storage(options)).pipe(
                Layer.provideMerge(
                  Layer.merge(database, WorkflowEngine.layerMemory),
                ),
              ),
            ),
          );
        },
      );

      it.effect(
        "commits chunks atomically and retrieves the current document",
        () => {
          const options = { bucket: makeBucket(), transferPath: "/transfer" };
          const processor = Layer.succeed(AssetProcessing, {
            limits: {
              processorVersion: 1,
              maxInputBytes: 100,
              maxOutputBytes: 100,
              concurrency: 1,
            },
            supports: () => true,
            extract: ({ bytes }) =>
              Effect.succeed({
                content: new TextDecoder().decode(bytes),
                chunks: [
                  {
                    ordinal: 0,
                    content: "hello",
                    headingPath: "intro",
                    byteStart: 0,
                    byteEnd: 5,
                    firstPage: null,
                    lastPage: null,
                  },
                ],
              }),
          });
          return Effect.gen(function* () {
            const assets = yield* Assets;
            const sql = yield* SqlClient.SqlClient;
            const upload = yield* assets.beginUpload({ ...actor, payload });
            yield* handleAssetTransfer(options, put(upload.uploadUrl));
            const assetId = upload.uploadToken;
            const scope = { assetId, organizationId: actor.organizationId };
            yield* assets.validateAndPublishUpload(
              { ...actor, uploadToken: assetId },
              { assetId, payload },
              "initial",
            );
            const { processingId } = yield* assets.getOverview(scope);
            if (!processingId) return yield* Effect.die("Missing processing");
            const text = yield* assets.extractForWorkflow(processingId);
            const chunk = text.chunks[0]!;
            yield* Effect.flip(
              assets.persistProcessing(processingId, {
                ...text,
                chunks: [chunk, chunk],
              }),
            );
            expect(
              yield* sql`SELECT id FROM asset_chunks WHERE processing_id=${processingId}`,
            ).toEqual([]);
            yield* assets.persistProcessing(processingId, text);
            expect((yield* assets.getOverview(scope)).totalChunks).toBe(1);
            const result = yield* assets.searchChunks({
              ...scope,
              language: "en",
              query: "Hello",
            });
            expect(result.hits[0]?.snippet).toContain("hello");
            const read = yield* assets.readChunks({
              ...scope,
              ids: [result.hits[0]!.id],
            });
            expect(read.chunks[0]).toMatchObject(chunk);
          }).pipe(
            Effect.ensuring(cleanup),
            Effect.provide(
              ProcessAssetDocumentV2.toLayer(() => Effect.void).pipe(
                Layer.provideMerge(
                  Assets.layerWithStorage(makeR2Storage(options), {
                    processor,
                  }),
                ),
                Layer.provideMerge(
                  Layer.merge(database, WorkflowEngine.layerMemory),
                ),
              ),
            ),
          );
        },
      );
    },
  );
}
