import { D1Client } from "@effect/sql-d1";
import { Assets, AssetScanner } from "@krak-stack/registry/assets";
import {
  R2FileStorage,
  type R2Bucket,
} from "@krak-stack/registry/file-storage/r2";
import { assetUploadScanWorkflowLayer } from "@krak-stack/registry/assets/workflows";
import { testS3Config } from "./test-s3";
import { S3FileStorage } from "@krak-stack/registry/file-storage/s3";
import { Effect, Layer, Stream } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { WorkflowEngine } from "effect/workflow";
import { sqlNames } from "../testing";

interface Bindings {
  DB: D1Client.D1ClientConfig["db"];
  FILES?: R2Bucket;
}

// Exercise both upload paths with D1 and the published package entry point.
export default {
  async fetch(request: Request, env: Bindings) {
    const client = D1Client.layer({
      db: env.DB,
      ...sqlNames,
    });
    const url = new URL(request.url);
    const signed = request.headers.has("x-test-presigned");
    const scanner = Layer.succeed(
      AssetScanner,
      AssetScanner.of({
        scan: () =>
          request.headers.has("x-test-zip")
            ? Effect.succeed({ _tag: "Clean" as const })
            : Effect.die("Multipart scan should never buffer the file"),
        scanStream: ({ stream, byteSize }) =>
          Stream.runFold(
            stream,
            () => 0,
            (n, chunk) => n + chunk.length,
          ).pipe(
            Effect.map((n) =>
              n === byteSize
                ? { _tag: "Clean" as const }
                : { _tag: "Unscannable" as const },
            ),
          ),
      }),
    );
    const options = {
      ...(request.headers.has("x-test-scan") ? { scanners: [scanner] } : {}),
      maxUploadBytes:
        url.pathname === "/begin" || url.pathname === "/publish-signed"
          ? 5
          : 5_000_000_000,
      partSize: 8 * 1024 * 1024,
      sqliteTransactions: "atomic-batch" as const,
    };
    const storage = env.FILES
      ? R2FileStorage.layer(env.FILES)
      : S3FileStorage.layer(testS3Config);
    const layer = Assets.layer({
      ...options,
      mode: env.FILES
        ? undefined
        : signed ||
            url.pathname === "/begin" ||
            url.pathname === "/publish-signed"
          ? "presigned"
          : "direct",
    }).pipe(Layer.provide(storage), Layer.provideMerge(client));
    const actor = { organizationId: "test", createdBy: "worker" };
    if (url.pathname.startsWith("/api/")) {
      const web = HttpRouter.toWebHandler(
        Assets.apiLayer({
          resolve: Effect.succeed({
            organizationId: actor.organizationId,
            actorId: request.headers.get("x-test-actor") ?? actor.createdBy,
            permissions: ["create", "update", "read"],
          }),
        }).pipe(
          HttpRouter.provideRequest(
            assetUploadScanWorkflowLayer.pipe(
              Layer.provideMerge(layer),
              Layer.provideMerge(WorkflowEngine.layerMemory),
            ),
          ),
          Layer.provide(HttpServer.layerServices),
        ),
        { disableLogger: true },
      );
      try {
        const response = await web.handler(request);
        // Keep the request-scoped workflow engine alive through the terminal SSE event.
        return url.pathname.endsWith("/complete")
          ? new Response(await response.text(), response)
          : response;
      } finally {
        await web.dispose();
      }
    }
    const payload = {
      name: "hello.txt",
      mimeType: "text/plain",
      byteSize: 5,
      checksum:
        "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
    };
    return Effect.runPromise(
      Effect.gen(function* () {
        const assets = yield* Assets;
        if (url.pathname === "/cleanup")
          return Response.json(yield* assets.cleanupExpiredUploads(actor));
        if (url.pathname === "/begin") {
          const { uploadUrl, uploadToken } = yield* assets.beginUpload({
            ...actor,
            payload,
          });
          return new Response(uploadUrl, {
            headers: { "x-upload-token": uploadToken },
          });
        }
        const assetId = url.searchParams.get("id") ?? "";
        const result = yield* assets.validateAndPublishUpload(
          { ...actor, uploadToken: assetId },
          {
            assetId,
            payload: yield* assets.getUploadIntent({
              ...actor,
              uploadToken: assetId,
            }),
          },
          `worker-execution-${assetId}`,
        );
        if (result.status !== "published")
          return new Response(null, { status: 409 });
        const { url: download } = yield* assets.download({ ...actor, assetId });
        return new Response(download);
      }).pipe(
        Effect.provide(
          assetUploadScanWorkflowLayer.pipe(
            Layer.provideMerge(layer),
            Layer.provideMerge(WorkflowEngine.layerMemory),
          ),
        ),
      ),
    );
  },
};
