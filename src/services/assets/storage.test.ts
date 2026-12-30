import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer, Schedule, Stream } from "effect";
import { Digest } from "effect/crypto";
import { host, transformedDatabases } from "../test-databases";
import { FetchHttpClient } from "effect/http";
import { makeTestS3, testS3Config } from "./test-s3.js";
import { S3FileStorage } from "../file-storage/s3.js";
import { WorkflowEngine } from "effect/workflow";
import { SqlClient } from "effect/sql";
import { AssetProcessing, AssetScanner, Assets } from "./index.js";
import { Zip } from "effect/encoding";
import { migrateAssets } from "./migrations/index.js";
import { ProcessAssetDocumentV2 } from "./workflow.js";
import { assetUploadScanWorkflowLayer } from "./workflows.js";
import { TestClock } from "effect/testing";

const withUploads = <Out, E, R>(layer: Layer.Layer<Out | Assets, E, R>) =>
  assetUploadScanWorkflowLayer.pipe(
    Layer.provideMerge(layer),
    Layer.provideMerge(WorkflowEngine.layerMemory),
  );

const storage = S3FileStorage.layer(testS3Config);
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
  yield* sql`DELETE FROM asset_upload_intents WHERE organization_id = ${actor.organizationId}`;
  yield* sql`DELETE FROM asset_upload_publications WHERE organization_id = ${actor.organizationId}`;
  yield* sql`DELETE FROM assets WHERE organization_id = ${actor.organizationId}`;
}).pipe(Effect.orDie);
const uploadFile = (fixture: ReturnType<typeof makeTestS3>, url: string) =>
  Effect.promise(() =>
    fixture.fetchS3(url, {
      method: "PUT",
      body: "hello",
      headers: { "content-type": payload.mimeType },
    }),
  );

for (const { name, layer: database, enabled } of transformedDatabases) {
  describe.skipIf(!enabled)(`Assets on ${host} with ${name} and S3`, () => {
    it.effect("rejects packages without scanners before staging", () =>
      Effect.gen(function* () {
        const assets = yield* Assets;
        expect(assets.uploadOptions.zipModes).toEqual(["preserve"]);
        const error = yield* Effect.flip(
          assets.beginUpload({
            ...actor,
            payload: {
              ...payload,
              name: "course.zip",
              mimeType: "application/zip",
              zipMode: "package",
            },
          }),
        );
        expect(error._tag).toBe("AssetUploadInvalid");
      }).pipe(
        Effect.provide(
          withUploads(Assets.layer().pipe(Layer.provide([storage, database]))),
        ),
        Effect.provideService(FetchHttpClient.Fetch, makeTestS3().fetchS3),
      ),
    );

    it.effect("reads a tenant ZIP only after all entries pass scanning", () => {
      const fixture = makeTestS3();
      const seen: string[] = [];
      let reject = false;
      const scanner = Layer.succeed(
        AssetScanner,
        AssetScanner.of({
          scan: ({ bytes }) =>
            Effect.sync(() => {
              const text = new TextDecoder().decode(bytes);
              seen.push(text);
              return reject && text === "two"
                ? ({ _tag: "Detected" } as const)
                : ({ _tag: "Clean" } as const);
            }),
        }),
      );
      return Effect.gen(function* () {
        const assets = yield* Assets;
        const bytes = yield* Stream.make(
          Zip.directory("empty"),
          Zip.file("a.txt", "one"),
          Zip.file("unit/a.png", "two"),
        ).pipe(Stream.pipeThroughChannel(Zip.encode()), Stream.mkUint8Array);
        const file = {
          name: "course.zip",
          mimeType: "application/zip",
          byteSize: bytes.length,
          zipMode: "package" as const,
          checksum: yield* Digest.Digest.use((d) =>
            d.digestHex(Digest.sha256, bytes),
          ).pipe(Effect.provide(Digest.layerWebCrypto)),
        };
        const publish = Effect.fnUntraced(function* (
          zipMode: "preserve" | "package",
        ) {
          const payload = { ...file, zipMode };
          const { uploadToken, uploadUrl } = yield* assets.beginUpload({
            ...actor,
            payload,
          });
          yield* Effect.promise(() =>
            fixture.fetchS3(uploadUrl, {
              method: "PUT",
              body: new Uint8Array(bytes),
              headers: { "content-type": file.mimeType },
            }),
          );
          const run = assets.validateAndPublishUpload(
            { ...actor, uploadToken },
            { payload, assetId: uploadToken },
            uploadToken,
          );
          const result = yield* run;
          if (result.status === "published") expect(yield* run).toEqual(result);
          return result;
        });
        const scope = {
          organizationId: actor.organizationId,
          assetId: (yield* publish("package")).uploadToken,
        };
        expect(
          (yield* Effect.flip(
            assets.readZipFolder({ ...scope, organizationId: "other" }),
          ))._tag,
        ).toBe("AssetNotFound");
        const folder = yield* assets.readZipFolder(scope);
        expect(folder.name).toBe("course");
        expect(folder.directories).toEqual(["empty", "unit"]);
        expect(
          folder.files.map((f) => [f.path, new TextDecoder().decode(f.bytes)]),
        ).toEqual([
          ["a.txt", "one"],
          ["unit/a.png", "two"],
        ]);
        expect(seen.slice(1)).toEqual(["one", "two"]);
        expect(
          yield* assets.openPackageFile({ ...scope, path: "unit/a.png" }),
        ).toEqual(folder.files[1]);
        reject = true;
        expect((yield* publish("package")).status).toBe("rejected");
        expect(yield* assets.list(scope)).toHaveLength(1);
        reject = false;
        seen.length = 0;
        const preserved = yield* publish("preserve");
        expect(seen).toHaveLength(1);
        expect(
          (yield* Effect.flip(
            assets.readZipFolder({ ...scope, assetId: preserved.uploadToken }),
          ))._tag,
        ).toBe("AssetUploadInvalid");
      }).pipe(
        Effect.ensuring(cleanup),
        Effect.provide(
          Assets.layer({ scanners: [scanner] }).pipe(
            Layer.provide(storage),
            Layer.provideMerge(database),
            withUploads,
          ),
        ),
        Effect.provideService(FetchHttpClient.Fetch, fixture.fetchS3),
      );
    });

    it.effect(
      "expires abandoned uploads without another request and retries storage failures",
      () => {
        const fixture = makeTestS3();
        return Effect.gen(function* () {
          const assets = yield* Assets;
          const sql = yield* SqlClient.SqlClient;
          const { uploadToken, uploadUrl } = yield* assets.beginUpload({
            ...actor,
            payload,
          });
          yield* uploadFile(fixture, uploadUrl);
          const key = new URL(uploadUrl).pathname;
          expect(fixture.objects.has(key)).toBe(true);
          // The detached workflow may still be scheduling its first timer when
          // the upload completes. Wait for each timer before advancing the clock.
          const waitForTimer = (delay: number) =>
            TestClock.testClockWith((clock) =>
              clock.withLive(
                Effect.sleep("5 millis").pipe(
                  Effect.repeat({
                    until: () => {
                      const { timestamp, sleeps } = clock.stateUnsafe();
                      return sleeps.some(
                        ([deadline]) => deadline === timestamp + delay,
                      );
                    },
                  }),
                  Effect.timeout("2 seconds"),
                ),
              ),
            );
          yield* waitForTimer(86_400_000);
          yield* TestClock.adjust("24 hours");
          yield* waitForTimer(300_000);
          expect(fixture.objects.has(key)).toBe(true);
          // SQL uses the database clock, independently of the workflow clock.
          const expired = sql.onDialect({
            pg: () => sql`now()-interval '1 minute'`,
            mysql: () => sql`0`,
            sqlite: () => sql`0`,
            mssql: () => sql`0`,
            clickhouse: () => sql`0`,
          });
          yield* sql`UPDATE asset_upload_intents SET expires_at=${expired}
          WHERE organization_id=${actor.organizationId} AND upload_token=${uploadToken}`;
          fixture.failDelete.add(key);
          yield* TestClock.adjust("5 minutes");
          yield* TestClock.withLive(
            Effect.sleep("5 millis").pipe(
              Effect.repeat({ until: () => fixture.failedDeletes.has(key) }),
              Effect.timeout("5 seconds"),
            ),
          );
          yield* waitForTimer(300_000);
          expect(fixture.objects.has(key)).toBe(true);
          fixture.failDelete.clear();
          yield* TestClock.adjust("5 minutes");
          yield* TestClock.withLive(
            sql`SELECT upload_token FROM asset_upload_intents
          WHERE organization_id=${actor.organizationId} AND upload_token=${uploadToken}`.pipe(
              Effect.repeat({
                until: (rows) => rows.length === 0,
                schedule: Schedule.spaced("10 millis"),
              }),
              Effect.timeout("2 seconds"),
            ),
          );
          expect(fixture.objects.has(key)).toBe(false);
        }).pipe(
          Effect.ensuring(cleanup),
          Effect.provide(
            Assets.layer().pipe(
              Layer.provide(storage),
              Layer.provideMerge(database),
              withUploads,
            ),
          ),
          Effect.provideService(FetchHttpClient.Fetch, fixture.fetchS3),
        );
      },
    );

    it.effect(
      "retries expired multipart cleanup without deleting active or published files",
      () => {
        const fixture = makeTestS3();
        return Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const assets = yield* Assets;
          const partChecksums = [payload.checksum, payload.checksum];
          const checksum = yield* Digest.Digest.use((d) =>
            d.digestHex(
              Digest.sha256,
              new TextEncoder().encode(partChecksums.join("")),
            ),
          ).pipe(Effect.provide(Digest.layerWebCrypto));
          const begin = Effect.gen(function* () {
            const { uploadToken } = yield* assets.beginUpload({
              ...actor,
              payload: {
                ...payload,
                byteSize: 6 * 1024 * 1024,
                partChecksums,
                checksum,
              },
            });
            const key = `/assets/organizations/${actor.organizationId}/multipart/${uploadToken}`;
            fixture.objects.set(key, new ArrayBuffer(1));
            return { key, uploadToken };
          });
          const abandoned = yield* begin;
          const published = yield* begin;
          const active = yield* begin;
          yield* sql`INSERT INTO asset_upload_publications (organization_id,upload_token,execution_id,asset_id)
          VALUES (${actor.organizationId},${published.uploadToken},${"published"},${published.uploadToken})`;
          const expired = sql.onDialect({
            pg: () => sql`now()-interval '1 minute'`,
            mysql: () => sql`0`,
            sqlite: () => sql`0`,
            mssql: () => sql`0`,
            clickhouse: () => sql`0`,
          });
          yield* sql`UPDATE asset_upload_intents SET expires_at=${expired}
          WHERE organization_id=${actor.organizationId} AND upload_token<>${active.uploadToken}`;
          expect(
            yield* assets.cleanupExpiredUploads({ organizationId: "other" }),
          ).toBe(0);
          fixture.failDelete.add(abandoned.key);
          expect(
            yield* Effect.flip(assets.cleanupExpiredUploads(actor)),
          ).toMatchObject({ _tag: "AssetStorageError" });
          fixture.failDelete.clear();
          expect(yield* assets.cleanupExpiredUploads(actor)).toBeGreaterThan(0);
          expect(yield* assets.cleanupExpiredUploads(actor)).toBe(0);
          expect(fixture.aborted).toEqual(new Set([abandoned.key]));
          expect([...fixture.objects.keys()]).toEqual([
            published.key,
            active.key,
          ]);
        }).pipe(
          Effect.ensuring(cleanup),
          Effect.provide(
            Assets.layer({ mode: "direct" }).pipe(
              Layer.provide(storage),
              Layer.provideMerge(database),
              withUploads,
            ),
          ),
          Effect.provideService(FetchHttpClient.Fetch, fixture.fetchS3),
        );
      },
    );
    it.effect(
      "scopes uploads and receipts, rejects stale replacements and preserves a deleted receipt",
      () => {
        const fixture = makeTestS3();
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
          const signed = new URL(upload.uploadUrl);
          expect(signed.searchParams.get("X-Amz-Credential")).toContain(
            "test-key/",
          );
          expect(signed.searchParams.get("X-Amz-Expires")).toBe("900");
          expect(signed.searchParams.get("X-Amz-SignedHeaders")).toBe(
            "content-length;content-type;host",
          );
          expect(signed.href).not.toContain(testS3Config.secretAccessKey);
          yield* uploadFile(fixture, upload.uploadUrl);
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
            yield* uploadFile(fixture, next.uploadUrl);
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
          const response = yield* Effect.promise(() =>
            fixture.fetchS3(download.url),
          );
          expect(yield* Effect.promise(() => response.text())).toBe("hello");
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
            Assets.layer().pipe(
              Layer.provide(storage),
              Layer.provideMerge(database),
              withUploads,
            ),
          ),
          Effect.provideService(FetchHttpClient.Fetch, fixture.fetchS3),
        );
      },
    );

    it.effect(
      "completes a direct upload and replacement under the same scoped ID",
      () => {
        const fixture = makeTestS3();
        return Effect.gen(function* () {
          const assets = yield* Assets;
          const complete = Effect.fnUntraced(function* (assetId?: string) {
            const file = { ...payload, assetId };
            const upload = yield* assets.createUpload({
              ...actor,
              payload: file,
            });
            yield* uploadFile(fixture, upload.uploadUrl);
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
            expect(fixture.objects.has(`/assets/${completed.objectKey}`)).toBe(
              true,
            );
            return completed;
          });
          const initial = yield* complete();
          const replacement = yield* complete(initial.id);
          expect(replacement.id).toBe(initial.id);
          expect(replacement.objectKey).not.toBe(initial.objectKey);
          expect(fixture.objects.has(`/assets/${initial.objectKey}`)).toBe(
            false,
          );
        }).pipe(
          Effect.ensuring(cleanup),
          Effect.provide(
            Assets.layer().pipe(
              Layer.provide(storage),
              Layer.provideMerge(
                Layer.merge(database, WorkflowEngine.layerMemory),
              ),
            ),
          ),
          Effect.provideService(FetchHttpClient.Fetch, fixture.fetchS3),
        );
      },
    );

    it.effect(
      "commits chunks atomically and retrieves the current document",
      () => {
        const fixture = makeTestS3();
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
          yield* uploadFile(fixture, upload.uploadUrl);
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
            Layer.merge(
              assetUploadScanWorkflowLayer,
              ProcessAssetDocumentV2.toLayer(() => Effect.void),
            ).pipe(
              Layer.provideMerge(
                Assets.layer({ processor }).pipe(Layer.provide(storage)),
              ),
              Layer.provideMerge(
                Layer.merge(database, WorkflowEngine.layerMemory),
              ),
            ),
          ),
          Effect.provideService(FetchHttpClient.Fetch, fixture.fetchS3),
        );
      },
    );
  });
}
