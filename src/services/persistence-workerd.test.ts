import { makeTestS3 } from "./assets/test-s3";
import { expect, it } from "@effect/vitest";
import { databases, host } from "./test-databases";

// The SQLite Emscripten factory must use a precompiled module inside workerd.
const bundle = async () => {
  const { build } = await import("esbuild");
  const result = await build({
    entryPoints: ["src/services/persistence-worker.ts"],
    bundle: true,
    write: false,
    platform: "node",
    conditions: ["workerd"],
    format: "esm",
    minify: true,
    banner: {
      js: `import {createRequire} from "node:module";const load=createRequire("/worker.mjs");const require=id=>id==="process"||id==="node:process"?process:load(id);`,
    },
    plugins: [
      {
        name: "worker-sqlite",
        setup(build) {
          build.onResolve(
            { filter: /^@effect\/wa-sqlite\/dist\/wa-sqlite\.mjs$/ },
            () => ({ path: "factory", namespace: "sqlite" }),
          );
          build.onLoad({ filter: /.*/, namespace: "sqlite" }, () => ({
            resolveDir: process.cwd(),
            contents: `import factory from "./node_modules/@effect/wa-sqlite/dist/wa-sqlite.mjs";
          import wasm from "./sqlite.wasm";
          export default ()=>factory({instantiateWasm(imports,done){
            const instance=new WebAssembly.Instance(wasm,imports);
            done(instance,wasm);
            return instance.exports;
          }});`,
          }));
          build.onResolve({ filter: /sqlite\.wasm$/ }, () => ({
            path: "./node_modules/@effect/wa-sqlite/dist/wa-sqlite.wasm",
            external: true,
          }));
        },
      },
    ],
  });
  return result.outputFiles[0]!.text;
};
let script: Promise<string> | undefined;
for (const { name, enabled, dialect, url } of databases) {
  it.skipIf(host === "bun" || !enabled)(
    `packaged services in workerd with ${name}`,
    async () => {
      const { Miniflare, Response: WorkerResponse } = await import("miniflare");
      const fixture = makeTestS3();
      const worker = new Miniflare({
        modules: [
          {
            type: "ESModule",
            path: "worker.mjs",
            contents: await (script ??= bundle()),
          },
          {
            type: "CompiledWasm",
            path: "node_modules/@effect/wa-sqlite/dist/wa-sqlite.wasm",
          },
        ],
        compatibilityDate: "2026-07-01",
        compatibilityFlags: ["nodejs_compat"],
        bindings: { DATABASE: dialect, URL: url },
        outboundService: async (request) => {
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
      });
      try {
        const response = await worker.dispatchFetch(
          "https://services.example/",
        );
        expect(response.status, await response.clone().text()).toBe(200);
        expect(await response.json()).toEqual({
          runtime: true,
          assets: true,
          rollback: true,
          tracking: true,
          publication: true,
          statistics: true,
          scoped: true,
          receipt: true,
          deletion: true,
        });
      } finally {
        await worker.dispose();
      }
    },
    30000,
  );
}
