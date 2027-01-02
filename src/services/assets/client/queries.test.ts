import { expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { Renderer } from "effect/ui";
import { BrowserHost, Html } from "effect/ui/html";
import { AssetsClient } from "./index.js";
import { assetLibraryLayer, DeleteAssets, RenameAsset } from "./commands.js";
import {
  visibleAssetPage,
  AssetList,
  assetListArgs,
  assetListLayer,
} from "./queries.js";

const clientLayer = AssetsClient.layer({ baseUrl: "https://app.example.test" });

it.effect.each(["partial", "lost response"])(
  "refreshes search and kind filters only in the mutated scope after rename and delete (%s)",
  (outcome) =>
    Effect.gen(function* () {
      const assetId = "6f0dac0c-af27-4830-ba7a-24110ef16a0a";
      const keptId = "8b926c4e-5137-4ad4-8406-bf855fed5eea";
      const date = new Date(0).toISOString();
      const row = {
        id: assetId,
        name: "old.png",
        mimeType: "image/png",
        byteSize: 42,
        createdAt: date,
        updatedAt: date,
      };
      let rows = [row, { ...row, id: keptId, name: "kept.png" }];
      let reads = 0;
      const transport = Layer.succeed(
        HttpClient.HttpClient,
        HttpClient.make((request, url) =>
          Effect.sync(() => {
            const respond = (response: Response) =>
              HttpClientResponse.fromWeb(request, response);
            if (request.method === "PATCH") {
              rows = rows.map((item) =>
                item.id === assetId ? { ...item, name: "new.png" } : item,
              );
              return respond(new Response(null, { status: 204 }));
            }
            if (request.method === "DELETE") {
              rows = rows.filter((item) => item.id !== assetId);
              return respond(
                outcome === "partial"
                  ? Response.json({
                      deletedIds: [assetId],
                      failures: [{ id: keptId, reason: "in_use" }],
                    })
                  : new Response(null, { status: 500 }),
              );
            }
            reads++;
            const search = url.searchParams.get("search") ?? "";
            return respond(
              Response.json({
                items: rows.filter((item) => item.name.includes(search)),
                stats: {
                  assetCount: rows.length,
                  storageUsedBytes: rows.length * 42,
                },
              }),
            );
          }),
        ),
      );
      const scopeKey = "actor:one";
      const old = { scopeKey, showFiles: false, search: "old" };
      const next = {
        scopeKey,
        showFiles: true,
        search: "new",
        kind: "image",
      } as const;
      const images = { scopeKey, showFiles: true, kind: "image" } as const;
      const other = { ...images, scopeKey: "actor:two" };
      yield* Effect.gen(function* () {
        const rename = yield* RenameAsset;
        const remove = yield* DeleteAssets;
        const original = yield* AssetList.get(other);
        expect((yield* AssetList.get(old)).items).toHaveLength(1);
        expect((yield* AssetList.get(next)).items).toHaveLength(0);
        expect((yield* AssetList.get(images)).items[0]?.name).toBe("old.png");
        yield* rename({ scopeKey, assetId, payload: { name: "new.png" } });
        expect((yield* AssetList.get(old)).items).toHaveLength(0);
        expect((yield* AssetList.get(next)).items[0]?.id).toBe(assetId);
        expect((yield* AssetList.get(images)).items[0]?.name).toBe("new.png");
        expect(yield* AssetList.get(other)).toEqual(original);
        expect(reads).toBe(7);
        const deletion = remove({
          scopeKey,
          payload: { ids: [assetId, keptId] },
        });
        if (outcome === "partial")
          expect((yield* deletion).failures).toHaveLength(1);
        else yield* Effect.flip(deletion);
        expect((yield* AssetList.get(next)).items).toHaveLength(0);
        const remaining = yield* AssetList.get(images);
        expect(remaining.items.map((item) => item.id)).toEqual([keptId]);
        expect(remaining.stats.assetCount).toBe(1);
        expect(yield* AssetList.get(other)).toEqual(original);
        expect(reads).toBe(9);
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            assetLibraryLayer.pipe(
              Layer.provide(clientLayer),
              Layer.provide(transport),
            ),
            Layer.succeed(Html.Host, BrowserHost.htmlHost),
            Layer.mock(Renderer.Refs, {}),
          ),
        ),
      );
    }),
);

it.effect("keys the library by auth scope and sends only listing filters", () =>
  Effect.gen(function* () {
    const urls: string[] = [];
    const file = "/api/assets/6f0dac0c-af27-4830-ba7a-24110ef16a0a/file";
    const date = new Date("2026-12-05");
    const transport = Layer.succeed(
      HttpClient.HttpClient,
      HttpClient.make((request, url) =>
        Effect.sync(() => {
          urls.push(url.href);
          return HttpClientResponse.fromWeb(
            request,
            Response.json({
              items: [
                {
                  id: "6f0dac0c-af27-4830-ba7a-24110ef16a0a",
                  name: `Logo ${urls.length}.png`,
                  mimeType: "image/png",
                  byteSize: 42,
                  createdAt: date.toISOString(),
                  updatedAt: date.toISOString(),
                  url: file,
                },
              ],
              stats: { assetCount: 12, storageUsedBytes: 500 },
            }),
          );
        }),
      ),
    );
    const layer = assetListLayer.pipe(
      Layer.provide(clientLayer),
      Layer.provide(transport),
    );
    yield* Effect.gen(function* () {
      const query = {
        search: "a & b",
        kind: "image",
      } as const;
      const first = { ...query, scopeKey: "actor:org-a", showFiles: true };
      expect(assetListArgs("actor:org-a", ["read"], query)).toBeUndefined();
      expect(assetListArgs("actor:org-a", ["list", "read"], query)).toEqual(
        first,
      );
      const page = yield* AssetList.get(first);
      expect(page.items[0]?.createdAt).toEqual(date);
      expect(page.items[0]?.url).toBe(file);
      expect(page.stats).toEqual({ assetCount: 12, storageUsedBytes: 500 });
      expect(yield* AssetList.get(first)).toEqual(page);
      expect(urls).toHaveLength(1);
      const other = yield* AssetList.get({
        ...first,
        scopeKey: "actor:org-b",
      });
      expect(other.items[0]?.name).toBe("Logo 2.png");
      const metadataOnly = yield* AssetList.get({
        ...first,
        showFiles: false,
      });
      expect(visibleAssetPage(metadataOnly, false).items[0]).not.toHaveProperty(
        "url",
      );
      expect(urls).toHaveLength(3);
      for (const href of urls) {
        const url = new URL(href);
        expect(url.pathname).toBe("/api/assets");
        expect(Object.fromEntries(url.searchParams)).toEqual({
          search: "a & b",
          kind: "image",
        });
      }
    }).pipe(Effect.provide(layer));
  }),
);

it.effect("preserves the server's permission denial as a query error", () =>
  Effect.gen(function* () {
    const transport = Layer.succeed(
      HttpClient.HttpClient,
      HttpClient.make((request) =>
        Effect.succeed(
          HttpClientResponse.fromWeb(
            request,
            Response.json({ _tag: "Forbidden" }, { status: 403 }),
          ),
        ),
      ),
    );
    const error = yield* AssetList.get({
      scopeKey: "actor:org",
      showFiles: true,
    }).pipe(
      Effect.provide(
        assetListLayer.pipe(
          Layer.provide(clientLayer),
          Layer.provide(transport),
        ),
      ),
      Effect.flip,
    );
    expect(error._tag).toBe("Forbidden");
  }),
);
