import { D1Client } from "@effect/sql-d1";
import {
  Assets,
  makeR2Binding,
  type AssetR2Bucket,
} from "@krak-stack/registry/assets/bound";
import { Effect, Layer } from "effect";
import { sqlNames } from "../testing";

interface Bindings {
  DB: D1Client.D1ClientConfig["db"];
  FILES: AssetR2Bucket;
}

// Exercise real request streams, native bindings, and the published package entry point.
export default {
  fetch(request: Request, env: Bindings) {
    const files = makeR2Binding({
      bucketId: "worker-files",
      bucket: env.FILES,
      transferPath: "/transfer",
    });
    const client = D1Client.layer({
      db: env.DB,
      ...sqlNames,
    });
    const layer = Assets.layerWithStorage(files.storage, {
      sqliteTransactions: "atomic-batch",
    }).pipe(Layer.provideMerge(client));
    const actor = { organizationId: "test", createdBy: "worker" };
    const payload = {
      name: "hello.txt",
      mimeType: "text/plain",
      byteSize: 5,
      checksum:
        "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
    };
    return Effect.runPromise(
      Effect.gen(function* () {
        const url = new URL(request.url);
        if (url.pathname === files.transferPath)
          return yield* files.handleTransfer(request);
        const assets = yield* Assets;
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
          { assetId, payload },
          "worker-execution",
        );
        if (result.status !== "published")
          return new Response(null, { status: 409 });
        const { url: download } = yield* assets.download({ ...actor, assetId });
        return new Response(download);
      }).pipe(Effect.provide(layer)),
    );
  },
};
