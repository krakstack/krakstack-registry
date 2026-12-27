import { expect, it } from "@effect/vitest";

// Miniflare launches a separate workerd process from its Node.js host.
it.skipIf(Boolean(process.versions.bun))(
  "publishes a private object through a Worker using D1 and R2",
  async () => {
    const [{ Miniflare }, { build }] = await Promise.all([
      import("miniflare"),
      import("esbuild"),
    ]);
    const bundle = await build({
      entryPoints: ["src/services/assets/test-worker.ts"],
      write: false,
      platform: "browser",
      format: "esm",
      bundle: true,
      conditions: ["workerd"],
      alias: { "@distilled.cloud/s3": "absent-optional-s3-peer" },
      minify: true,
    });
    const worker = new Miniflare({
      modules: true,
      script: bundle.outputFiles[0]!.text,
      d1Databases: ["DB"],
      r2Buckets: ["FILES"],
      compatibilityDate: "2026-07-01",
    });
    try {
      const origin = "https://assets.example";
      const start = await worker.dispatchFetch(`${origin}/begin`);
      expect(start.status).toBe(200);
      const upload = origin + (await start.text());
      const put = () =>
        worker.dispatchFetch(upload, {
          method: "PUT",
          body: "hello",
          headers: { "content-type": "text/plain", "content-length": "5" },
        });
      expect((await put()).status).toBe(204);
      expect((await put()).status).toBe(404);
      const publish = await worker.dispatchFetch(
        `${origin}/publish?id=${start.headers.get("x-upload-token")}`,
      );
      expect(publish.status).toBe(200);
      const download = await worker.dispatchFetch(
        origin + (await publish.text()),
      );
      expect(download.status).toBe(200);
      expect(await download.text()).toBe("hello");
    } finally {
      await worker.dispose();
    }
  },
  20000,
);
