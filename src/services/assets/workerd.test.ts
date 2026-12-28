import { makeTestS3 } from "./test-s3";
import { Zip } from "effect/encoding";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Schema, Stream } from "effect";
import { NodeFileSystem } from "@effect/platform-node";
import { Digest } from "effect/crypto";
import { AssetPartUrl, AssetUploadStartSchema } from "./api.schema";

// Miniflare launches a separate workerd process from its Node.js host.
it.skipIf(Boolean(process.versions.bun)).each(["direct", "presigned", "r2"])(
  "publishes through D1 with %s multipart and a streaming scanner",
  async (mode) => {
    const [{ Miniflare, Response: WorkerResponse }, { build }] =
      await Promise.all([import("miniflare"), import("esbuild")]);
    const bundle = await build({
      entryPoints: ["src/services/assets/test-worker.ts"],
      write: false,
      platform: "browser",
      format: "esm",
      bundle: true,
      conditions: ["workerd"],
      minify: true,
    });
    const fixture = makeTestS3();
    const fs = await Effect.runPromise(
      FileSystem.FileSystem.pipe(Effect.provide(NodeFileSystem.layer)),
    );
    const directory = await Effect.runPromise(
      fs.makeTempDirectory({ prefix: "assets-multipart-" }),
    );
    const file = `${directory}/object`;
    const sizes = new Map<number, number>();
    const hash = (bytes: Uint8Array) =>
      Effect.runPromise(
        Digest.Digest.use((d) => d.digestHex(Digest.sha256, bytes)).pipe(
          Effect.provide(Digest.layerWebCrypto),
        ),
      );
    const partChecksums: string[] = [];
    let deleted = false;
    let assembled = 0;
    let partWrites = 0;
    let reads = 0;
    const store = async (number: number, bytes: Uint8Array) => {
      expect(await hash(bytes)).toBe(partChecksums[number - 1]);
      if (!sizes.has(number)) {
        expect(number).toBe(sizes.size + 1);
        await Effect.runPromise(fs.writeFile(file, bytes, { flag: "a" }));
      }
      sizes.set(number, bytes.length);
    };
    const native = mode === "r2";
    const worker = new Miniflare({
      r2Buckets: native ? ["FILES"] : [],
      modules: true,
      script: bundle.outputFiles[0]!.text,
      d1Databases: ["DB"],
      outboundService: async (request) => {
        if (native) throw new Error("R2 binding must not call S3");
        const url = new URL(request.url);
        if (url.pathname.includes("/multipart/")) {
          expect(request.headers.has("authorization")).toBe(true);
          const xml = (body: string) =>
            new WorkerResponse(body, {
              headers: { "content-type": "application/xml" },
            });
          if (url.searchParams.has("uploads"))
            return xml(
              "<InitiateMultipartUploadResult><UploadId>test-id</UploadId></InitiateMultipartUploadResult>",
            );
          if (request.method === "HEAD")
            return new WorkerResponse(
              null,
              assembled === 0
                ? { status: 404 }
                : {
                    headers: { "content-length": String(assembled) },
                  },
            );
          if (request.method === "DELETE") {
            deleted = true;
            return new WorkerResponse(null, { status: 204 });
          }
          if (
            request.method === "GET" &&
            !request.headers.has("range") &&
            !url.searchParams.has("uploadId")
          ) {
            reads++;
            return new WorkerResponse(
              Stream.toReadableStream(
                fs.stream(file, { chunkSize: 256 * 1024 }),
              ),
              { headers: { "content-length": String(assembled) } },
            );
          }
          if (!request.headers.has("range"))
            expect(url.searchParams.get("uploadId")).toBe("test-id");
          if (request.method === "PUT") {
            partWrites++;
            if (assembled)
              return new WorkerResponse(
                "<Error><Code>NoSuchUpload</Code></Error>",
                { status: 404, headers: { "content-type": "application/xml" } },
              );
            const number = Number(url.searchParams.get("partNumber"));
            const bytes = new Uint8Array(await request.arrayBuffer());
            await store(number, bytes);
            return new WorkerResponse(null, {
              headers: { etag: `"part-${number}"` },
            });
          }
          if (request.method === "GET" && request.headers.has("range")) {
            expect(request.headers.get("range")).toBe(
              `bytes=${assembled - 10}-${assembled - 1}`,
            );
            const bytes = new Uint8Array(10);
            await Effect.runPromise(
              Effect.scoped(
                Effect.gen(function* () {
                  const handle = yield* fs.open(file);
                  expect(
                    yield* handle.read(bytes, {
                      position: BigInt(assembled - 10),
                    }),
                  ).toBe(10);
                }),
              ),
            );
            return new WorkerResponse(bytes, {
              status: 206,
              headers: {
                "content-range": `bytes ${assembled - 10}-${assembled - 1}/${assembled}`,
                "content-length": "10",
              },
            });
          }
          if (request.method === "GET")
            return xml(
              `<ListPartsResult>${[...sizes].map(([n, size]) => `<Part><PartNumber>${n}</PartNumber><ETag>"part-${n}"</ETag><Size>${size}</Size></Part>`).join("")}</ListPartsResult>`,
            );
          const body = await request.text();
          expect(
            [
              ...body.matchAll(
                /<ETag>(?:&quot;|")part-(\d+)(?:&quot;|")<\/ETag>/g,
              ),
            ].map((m) => Number(m[1])),
          ).toEqual([...sizes.keys()]);
          expect(
            [...body.matchAll(/<PartNumber>(\d+)<\/PartNumber>/g)].map((m) =>
              Number(m[1]),
            ),
          ).toEqual([...sizes.keys()]);
          assembled = Number((await Effect.runPromise(fs.stat(file))).size);
          return xml(
            "<CompleteMultipartUploadResult><ETag>assembled</ETag></CompleteMultipartUploadResult>",
          );
        }
        const response = await fixture.fetchS3(request.url, {
          method: request.method,
          headers: [...request.headers],
          body: request.body ? await request.arrayBuffer() : undefined,
        });
        return new WorkerResponse(
          response.body ? await response.arrayBuffer() : null,
          { status: response.status },
        );
      },
      compatibilityDate: "2026-07-01",
    });
    try {
      const origin = "https://assets.example";
      if (!native) {
        const start = await worker.dispatchFetch(`${origin}/begin`);
        expect(start.status).toBe(200);
        const upload = await start.text();
        expect(new URL(upload).searchParams.has("X-Amz-Signature")).toBe(true);
        const put = await fixture.fetchS3(upload, {
          method: "PUT",
          body: "hello",
          headers: { "content-type": "text/plain" },
        });
        expect(put.status).toBe(200);
        const publish = await worker.dispatchFetch(
          `${origin}/publish-signed?id=${start.headers.get("x-upload-token")}`,
        );
        expect(publish.status).toBe(200);
        const download = await fixture.fetchS3(await publish.text());
        expect(download.status).toBe(200);
        expect(await download.text()).toBe("hello");
      }

      const begin = async (assetId?: string) => {
        const response = await worker.dispatchFetch(`${origin}/api/assets`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            assetId,
            name: "hello.txt",
            mimeType: "text/plain",
            byteSize: 5,
            checksum:
              "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
          }),
        });
        expect(response.status, await response.clone().text()).toBe(200);
        return Schema.decodeUnknownSync(AssetUploadStartSchema)(
          await response.json(),
        );
      };
      const direct = await begin();
      const send = async (
        path: string,
        body = "hello",
        actor = "worker",
        type = "text/plain",
      ) =>
        (
          await worker.dispatchFetch(origin + path, {
            method: "PUT",
            body,
            headers: { "content-type": type, "x-test-actor": actor },
          })
        ).status;
      expect(direct.uploadUrl).toBe(`/api/assets/${direct.assetId}/upload`);
      const before = fixture.objects.size;
      expect(await send(direct.uploadUrl, "hello", "other")).toBe(404);
      expect(await send(direct.uploadUrl, "hello", "worker", "image/png")).toBe(
        400,
      );
      expect(await send(direct.uploadUrl, "bad")).toBe(400);
      expect(await send(direct.uploadUrl, "wrong")).toBe(400);
      expect(fixture.objects.size).toBe(before);
      expect(await send(direct.uploadUrl)).toBe(204);
      const published = await worker.dispatchFetch(
        `${origin}/publish?id=${direct.assetId}`,
      );
      expect(published.status, await published.clone().text()).toBe(200);
      const path = await published.text();
      expect(path).toBe(`/api/assets/${direct.assetId}/file`);
      const preview = await worker.dispatchFetch(origin + path);
      expect(preview.status).toBe(200);
      expect(preview.headers.get("content-type")).toBe("text/plain");
      expect(preview.headers.get("content-disposition")).toContain("inline");
      expect(await preview.text()).toBe("hello");
      const invalidRange = await worker.dispatchFetch(origin + path, {
        headers: { range: "bytes=5-" },
      });
      expect(invalidRange.status).toBe(416);
      expect(invalidRange.headers.get("content-range")).toBe("bytes */5");
      const db = await worker.getD1Database("DB");
      await db
        .prepare("UPDATE assets SET mime_type='image/svg+xml' WHERE id=?")
        .bind(direct.assetId)
        .run();
      const activeContent = await worker.dispatchFetch(origin + path);
      expect(activeContent.headers.get("content-type")).toBe(
        "application/octet-stream",
      );
      expect(activeContent.headers.get("content-disposition")).toContain(
        "attachment",
      );
      expect(await activeContent.text()).toBe("hello");
      expect(await send(direct.uploadUrl)).toBe(404);
      const replacement = await begin(direct.assetId);
      expect(replacement.uploadUrl).toBe(
        `${direct.uploadUrl}?attemptId=${replacement.attemptId}`,
      );
      expect(await send(`/api/assets/${replacement.attemptId}/upload`)).toBe(
        404,
      );
      expect(await send(replacement.uploadUrl)).toBe(204);
      const options = await worker.dispatchFetch(
        `${origin}/api/assets/upload/options`,
      );
      const partSize = 8 * 1024 * 1024;
      expect(await options.json()).toEqual({
        zipModes: ["preserve"],
        partSize,
        maxUploadBytes: 5_000_000_000,
      });
      if (mode === "direct") {
        const archive = await Effect.runPromise(
          Stream.make(
            Zip.file("one.txt", "one"),
            Zip.file("nested/two.txt", "two"),
          ).pipe(Stream.pipeThroughChannel(Zip.encode()), Stream.mkUint8Array),
        );
        const headers = { "x-test-zip": "1", "x-test-scan": "1" };
        const beginZip = await worker.dispatchFetch(`${origin}/api/assets`, {
          method: "POST",
          headers: { ...headers, "content-type": "application/json" },
          body: JSON.stringify({
            name: "test.zip",
            mimeType: "application/zip",
            zipMode: "package",
            checksum: await hash(archive),
            byteSize: archive.length,
          }),
        });
        const target = Schema.decodeUnknownSync(AssetUploadStartSchema)(
          await beginZip.json(),
        );
        const sent = await worker.dispatchFetch(origin + target.uploadUrl, {
          method: "PUT",
          headers: { ...headers, "content-type": "application/zip" },
          body: new Uint8Array(archive),
        });
        expect(sent.status).toBe(204);
        const completed = await worker.dispatchFetch(
          `${origin}/api/assets/${target.assetId}/complete`,
          { method: "POST", headers },
        );
        expect(await completed.text()).toContain('"uploadStatus":"published"');
        const imported = await worker.dispatchFetch(
          `${origin}/api/assets/${target.assetId}/file`,
        );
        expect(await hash(new Uint8Array(await imported.arrayBuffer()))).toBe(
          await hash(archive),
        );
      }
      const byteSize =
        process.env.ASSETS_TEST_5GB === "1"
          ? 5_000_000_000
          : 101 * 1024 * 1024 + 13;
      const signed = mode === "presigned";
      const headers = {
        "x-test-scan": "1",
        ...(signed ? { "x-test-presigned": "1" } : {}),
      };
      const chunk = (i: number) =>
        new Uint8Array(Math.min(partSize, byteSize - i * partSize)).fill(
          (i + 1) % 256,
        );
      for (let i = 0; i * partSize < byteSize; i++)
        partChecksums.push(await hash(chunk(i)));
      const beginLarge = async (size = byteSize) => {
        const checksums = partChecksums.slice(0, Math.ceil(size / partSize));
        const response = await worker.dispatchFetch(`${origin}/api/assets`, {
          method: "POST",
          headers: { ...headers, "content-type": "application/json" },
          body: JSON.stringify({
            name: "large.txt",
            mimeType: "text/plain",
            byteSize: size,
            partChecksums: checksums,
            checksum: await hash(new TextEncoder().encode(checksums.join(""))),
          }),
        });
        expect(response.status, await response.clone().text()).toBe(200);
        return Schema.decodeUnknownSync(AssetUploadStartSchema)(
          await response.json(),
        );
      };
      const large = await beginLarge();
      expect(large.partSize).toBe(partSize);
      expect(Boolean(large.presignedParts)).toBe(signed);
      if (!signed) {
        expect(await send(large.uploadUrl)).toBe(400);
        expect(await send(large.uploadUrl + "?partNumber=1")).toBe(400);
        const corrupt = chunk(0);
        corrupt[corrupt.length - 1] = 0;
        const rejected = await worker.dispatchFetch(
          `${origin}${large.uploadUrl}?partNumber=1`,
          {
            method: "PUT",
            headers: { "content-type": "text/plain" },
            body: corrupt,
          },
        );
        expect(rejected.status).toBe(400);
        expect(sizes.size).toBe(0);
      } else {
        const denied = await worker.dispatchFetch(
          `${origin}${large.uploadUrl}?partNumber=1`,
          { method: "POST", headers: { ...headers, "x-test-actor": "other" } },
        );
        expect(denied.status).toBe(404);
      }
      const putPart = async (i: number, bytes: Uint8Array<ArrayBuffer>) => {
        if (signed) {
          const signedPart = await worker.dispatchFetch(
            `${origin}${large.uploadUrl}?partNumber=${i + 1}`,
            { method: "POST", headers },
          );
          expect(signedPart.status, await signedPart.clone().text()).toBe(200);
          const { url } = Schema.decodeUnknownSync(AssetPartUrl)(
            await signedPart.json(),
          );
          const target = new URL(url);
          expect(target.searchParams.get("uploadId")).toBe("test-id");
          expect(target.searchParams.get("partNumber")).toBe(String(i + 1));
          expect(target.searchParams.get("X-Amz-SignedHeaders")).toContain(
            "content-length",
          );
          expect(target.searchParams.has("X-Amz-Signature")).toBe(true);
          await store(i + 1, bytes);
          return;
        }
        const result = await worker.dispatchFetch(
          origin + large.uploadUrl + `?partNumber=${i + 1}`,
          {
            method: "PUT",
            headers: { "content-type": "text/plain" },
            body: bytes,
          },
        );
        expect(result.status, `part ${i + 1}: ${await result.text()}`).toBe(
          204,
        );
      };
      await putPart(0, chunk(0));
      const complete = () =>
        worker.dispatchFetch(`${origin}/api/assets/${large.assetId}/complete`, {
          method: "POST",
          headers,
        });
      expect((await complete()).status).toBe(400);
      for (let i = 0; i < partChecksums.length; i++) await putPart(i, chunk(i));
      if (!signed) {
        if (!native) expect(assembled).toBe(byteSize);
        const writesBeforeRetry = partWrites;
        await putPart(
          partChecksums.length - 1,
          chunk(partChecksums.length - 1),
        );
        expect(partWrites).toBe(writesBeforeRetry);
      }
      const result = await complete();
      const events = await result.text();
      expect(result.status, events).toBe(200);
      expect(events).toContain('"uploadStatus":"published"');
      if (native) {
        const bucket = await worker.getR2Bucket("FILES");
        expect(
          (await bucket.list({ prefix: "asset-parts/" })).objects,
        ).toHaveLength(0);
        expect(
          (await bucket.list()).objects.some((o) => o.size === byteSize),
        ).toBe(true);
      } else {
        expect(assembled).toBe(byteSize);
        expect(reads).toBe(1);
      }
      const tail = await worker.dispatchFetch(
        `${origin}/api/assets/${large.assetId}/file`,
        { headers: { range: "bytes=-10" } },
      );
      expect(tail.status).toBe(206);
      expect(tail.headers.get("content-range")).toBe(
        `bytes ${byteSize - 10}-${byteSize - 1}/${byteSize}`,
      );
      expect(new Uint8Array(await tail.arrayBuffer())).toEqual(
        new Uint8Array(10).fill(partChecksums.length % 256),
      );
      // Re-read the complete object from disk without retaining 5 GB in the test host.
      if (!native)
        await Effect.runPromise(
          Effect.scoped(
            Effect.gen(function* () {
              const handle = yield* fs.open(file);
              const digest = yield* Digest.Digest;
              for (const [number, length] of sizes) {
                const bytes = new Uint8Array(length);
                let offset = 0;
                while (offset < length) {
                  const n = yield* handle.read(bytes.subarray(offset));
                  expect(n).toBeGreaterThan(0);
                  offset += n;
                }
                expect(yield* digest.digestHex(Digest.sha256, bytes)).toBe(
                  partChecksums[number - 1],
                );
              }
            }),
          ).pipe(Effect.provide(Digest.layerWebCrypto)),
        );
      const row = await db
        .prepare("SELECT checksum,byte_size FROM assets WHERE id=?")
        .bind(large.assetId)
        .first();
      expect(row).toEqual({
        byte_size: byteSize,
        checksum: `sha256-parts-v1:${partSize}:${await hash(new TextEncoder().encode(partChecksums.join("")))}`,
      });
      const expireAndSweep = async (assetId: string) => {
        await db
          .prepare(
            "UPDATE asset_upload_intents SET expires_at=0 WHERE upload_token=?",
          )
          .bind(assetId)
          .run();
        expect(
          await (await worker.dispatchFetch(`${origin}/cleanup`)).json(),
        ).toBe(1);
      };
      await expireAndSweep(large.assetId);
      expect(deleted).toBe(false);
      if (native) {
        const abandoned = await beginLarge();
        const bucket = await worker.getR2Bucket("FILES");
        const receipts = async () =>
          (await bucket.list({ prefix: "asset-parts/" })).objects;
        const sendPart = (url: string, i: number) =>
          worker.dispatchFetch(origin + url + `?partNumber=${i + 1}`, {
            method: "PUT",
            headers: { "content-type": "text/plain" },
            body: chunk(i),
          });
        expect((await sendPart(abandoned.uploadUrl, 0)).status).toBe(204);
        expect(
          (await sendPart(abandoned.uploadUrl, partChecksums.length - 1))
            .status,
        ).toBe(400);
        expect(await receipts()).toHaveLength(1);
        await expireAndSweep(abandoned.assetId);
        expect(await receipts()).toHaveLength(0);

        // The final PUT seals the R2 object before the client requests publication.
        const sealed = await beginLarge(2 * partSize);
        expect((await sendPart(sealed.uploadUrl, 0)).status).toBe(204);
        expect((await sendPart(sealed.uploadUrl, 1)).status).toBe(204);
        const sealedExists = async () =>
          (await bucket.list()).objects.some((o) => o.size === 2 * partSize);
        expect(await sealedExists()).toBe(true);
        await expireAndSweep(sealed.assetId);
        expect(await sealedExists()).toBe(false);
        expect(
          (await bucket.list()).objects.some((o) => o.size === byteSize),
        ).toBe(true);
      }
    } finally {
      await Promise.all([
        worker.dispose(),
        Effect.runPromise(fs.remove(directory, { recursive: true })),
      ]);
    }
  },
  process.env.ASSETS_TEST_5GB === "1" ? 600000 : 30000,
);
