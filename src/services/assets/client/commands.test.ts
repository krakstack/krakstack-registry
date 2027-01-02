import { describe, expect, it } from "@effect/vitest";
import { vi } from "vitest";
import { Effect, Fiber, Layer } from "effect";
import { TestClock } from "effect/testing";
import { HttpClient, HttpClientResponse } from "effect/http";
import { Reactivity } from "effect/reactivity";
import { AssetLibraryActions } from "./library.js";

import { AssetsClient } from "./index.js";
import {
  assetLibraryLayer,
  fileMimeType,
  publishAsset,
  uploadAsset,
} from "./commands.js";
import { AssetList } from "./queries.js";

const sse = (...states: object[]) =>
  new Response(
    states.map((state) => `data: ${JSON.stringify(state)}\n\n`).join(""),
    {
      headers: { "content-type": "text/event-stream" },
    },
  );

it.effect.each(["direct", "presigned"])(
  "slices a %s replacement and retries only the failed PUT",
  (mode) =>
    Effect.gen(function* () {
      const partSize = 6 * 1024 * 1024;
      const assetId = crypto.randomUUID();
      const attemptId = crypto.randomUUID();
      const uploadUrl = `/api/assets/${assetId}/upload?attemptId=${attemptId}`;
      const signed = mode === "presigned";
      let signatures = 0;
      const partUrl = (number: number) =>
        signed
          ? `https://bucket.example.test/part/${number}?signed=1`
          : `${uploadUrl}&partNumber=${number}`;
      const sent: [string, number][] = [];
      let permanent = false;
      class Transfer {
        upload = {};
        status = 204;
        timeout = 0;
        url = "";
        onload = () => {};
        open(_method: string, url: string) {
          this.url = url;
        }
        setRequestHeader() {}
        abort() {}
        send(blob: Blob) {
          sent.push([this.url, blob.size]);
          expect(this.timeout).toBeGreaterThan(0);
          if (permanent) this.status = 403;
          if (sent.length === 2) this.status = 503;
          this.onload();
        }
      }
      vi.stubGlobal("XMLHttpRequest", Transfer);
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => vi.unstubAllGlobals()),
      );
      const layer = AssetsClient.layer({
        baseUrl: "https://app.example.test",
      }).pipe(
        Layer.provide(
          Layer.succeed(
            HttpClient.HttpClient,
            HttpClient.make((request) =>
              Effect.sync(() => {
                if (request.url.endsWith("/upload/part")) {
                  signatures++;
                  expect(request.urlParams).toContainEqual([
                    "attemptId",
                    attemptId,
                  ]);
                  expect(request.urlParams).toContainEqual([
                    "partNumber",
                    String(signatures),
                  ]);
                  return HttpClientResponse.fromWeb(
                    request,
                    Response.json({ url: partUrl(signatures) }),
                  );
                }
                return HttpClientResponse.fromWeb(
                  request,
                  Response.json(
                    request.method === "GET"
                      ? { partSize, maxUploadBytes: partSize * 2 }
                      : {
                          partSize,
                          assetId,
                          attemptId,
                          uploadUrl,
                          ...(signed ? { presignedParts: true } : {}),
                          contentType: "text/plain",
                        },
                  ),
                );
              }),
            ),
          ),
        ),
      );
      class SlicedFile extends File {
        override arrayBuffer(): Promise<ArrayBuffer> {
          throw new Error("Read the entire file");
        }
      }
      const file = new SlicedFile(
        [new Uint8Array(partSize + 3)],
        "example.txt",
        {
          type: "text/plain",
        },
      );
      const upload = uploadAsset(file, () => {}, assetId).pipe(
        Effect.provide(layer),
      );
      const fiber = yield* Effect.forkChild(upload);
      yield* TestClock.adjust("500 millis").pipe(
        Effect.repeat({ until: () => sent.length === 3 }),
      );
      expect(yield* Fiber.join(fiber)).toEqual({ assetId, attemptId });
      expect(sent).toEqual([
        [partUrl(1), partSize],
        [partUrl(2), 3],
        [partUrl(2), 3],
      ]);
      permanent = true;
      signatures = 0;
      expect(yield* Effect.flip(upload)).toMatchObject({ status: 403 });
      expect(sent).toHaveLength(4);
    }),
);

it.effect(
  "streams finalization progress and finishes without polling the asset",
  () =>
    Effect.gen(function* () {
      const assetId = "6f0dac0c-af27-4830-ba7a-24110ef16a0a";
      const pending = { assetId, uploadStatus: "pending", phase: "verifying" };
      const paths: string[] = [];
      let malwareChecks = 0;
      const result = yield* publishAsset(
        { assetId, scopeKey: "actor:org" },
        () => {
          malwareChecks++;
        },
      ).pipe(
        Effect.provide(
          AssetsClient.layer({ baseUrl: "https://app.example.test" }).pipe(
            Layer.provide(
              Layer.succeed(
                HttpClient.HttpClient,
                HttpClient.make((request) =>
                  Effect.sync(() => {
                    const url = new URL(request.url);
                    expect(url.search).toBe("");
                    const path = url.pathname;
                    paths.push(`${request.method} ${path}`);
                    const response = sse(
                      pending,
                      { ...pending, phase: "scanning-malware" },
                      { assetId, uploadStatus: "published" },
                    );
                    return HttpClientResponse.fromWeb(request, response);
                  }),
                ),
              ),
            ),
            Layer.merge(Reactivity.layer),
          ),
        ),
      );
      expect(result.uploadStatus).toBe("published");
      expect(malwareChecks).toBe(1);
      expect(paths).toEqual([`POST /api/assets/${assetId}/complete`]);
    }),
);

it.effect(
  "publication refreshes only the originating scope's filtered and unfiltered lists after a successful scan",
  () =>
    Effect.gen(function* () {
      const assetId = "6f0dac0c-af27-4830-ba7a-24110ef16a0a";
      let reads = 0;
      let uploadStatus = "rejected";
      const layer = assetLibraryLayer.pipe(
        Layer.provideMerge(
          AssetsClient.layer({ baseUrl: "https://app.example.test" }),
        ),
        Layer.provide(
          Layer.succeed(
            HttpClient.HttpClient,
            HttpClient.make((request) =>
              Effect.sync(() =>
                HttpClientResponse.fromWeb(
                  request,
                  request.method === "POST"
                    ? sse(
                        {
                          assetId,
                          uploadStatus: "pending",
                          phase: "scanning-malware",
                        },
                        { assetId, uploadStatus },
                      )
                    : Response.json({
                        items: [],
                        stats: {
                          assetCount: ++reads,
                          storageUsedBytes: 0,
                        },
                      }),
                ),
              ),
            ),
          ),
        ),
      );
      yield* Effect.gen(function* () {
        const actions = yield* AssetLibraryActions;
        const scopeKey = "actor:org";
        const lists = (scopeKey: string) =>
          Effect.forEach(
            [
              { scopeKey, showFiles: true },
              { scopeKey, showFiles: false },
              { scopeKey, showFiles: true, search: "report" },
              { scopeKey, showFiles: false, kind: "document" as const },
            ],
            (args) => AssetList.get(args),
          );
        const original = yield* lists(scopeKey);
        const other = yield* lists("actor:other");
        expect(reads).toBe(8);
        const upload = { assetId, scopeKey };
        const onMalwareCheck = vi.fn();
        expect((yield* actions.publish(upload, onMalwareCheck)).status).toBe(
          "rejected",
        );
        expect(onMalwareCheck).toHaveBeenCalledTimes(1);
        expect(yield* lists(scopeKey)).toEqual(original);
        expect(yield* lists("actor:other")).toEqual(other);
        expect(reads).toBe(8);
        uploadStatus = "published";
        expect((yield* actions.publish(upload, onMalwareCheck)).status).toBe(
          "published",
        );
        expect(onMalwareCheck).toHaveBeenCalledTimes(2);
        expect(
          (yield* lists(scopeKey)).map((page) => page.stats.assetCount),
        ).toEqual([9, 10, 11, 12]);
        expect(yield* lists("actor:other")).toEqual(other);
        expect(reads).toBe(12);
      }).pipe(Effect.provide(layer));
    }),
);

describe("fileMimeType", () => {
  it.each([
    ["sample.json", "text/plain", "application/json"],
    ["sample.md", "application/octet-stream", "text/markdown"],
    ["sample.txt", "application/octet-stream", "text/plain"],
    ["export.zip", "", "application/zip"],
    ["export.ZIP", "application/x-zip-compressed", "application/zip"],
  ])("uses the canonical MIME type for %s", (name, type, expected) => {
    expect(fileMimeType({ name, type })).toBe(expected);
  });

  it("keeps the browser MIME type for extensions without a canonical mapping", () => {
    expect(fileMimeType({ name: "sample.pdf", type: "application/pdf" })).toBe(
      "application/pdf",
    );
  });

  it.each(["sample.constructor", "sample.__proto__", "json"])(
    "does not treat %s as a known extension",
    (name) => {
      expect(fileMimeType({ name, type: "text/plain" })).toBe("text/plain");
    },
  );
});

it.effect(
  "rejects oversized files before reading them or calling the API",
  () =>
    Effect.gen(function* () {
      let reads = 0;
      class OversizedFile extends File {
        override get size() {
          return 5_000_000_001;
        }
        override arrayBuffer() {
          reads++;
          return super.arrayBuffer();
        }
      }
      const error = yield* uploadAsset(
        new OversizedFile([], "sample.pdf"),
        () => {},
      ).pipe(
        Effect.provide(
          AssetsClient.layer().pipe(
            Layer.provide(
              Layer.succeed(
                HttpClient.HttpClient,
                HttpClient.make(() =>
                  Effect.die("Oversized uploads must not call the API"),
                ),
              ),
            ),
          ),
        ),
        Effect.flip,
      );
      expect(error._tag).toBe("SchemaError");
      expect(reads).toBe(0);
    }),
);
