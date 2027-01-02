import { expect, it } from "@effect/vitest";
import { Deferred, Effect, Layer } from "effect";
import { HttpApiError } from "effect/http-api";
import { Reactivity } from "effect/reactivity";
import { Query } from "effect/ui";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { AssetTable, AssetTableEvents } from "./html";
import { RunAssetUpload } from "../asset-input";
import { assets, previewExamples } from "./index.preview";
import {
  AssetLibraryActions,
  AssetList,
  PackageContents,
  RenameAsset,
  DeleteAssets,
  disabledAssetListLayer,
} from "../../library";

const host = Layer.mergeAll(
  TestHost.layer(),
  Reactivity.layer,
  Layer.mock(RunAssetUpload, {}),
);
const staticRows = Layer.mergeAll(
  host,
  Query.layer().pipe(Layer.provide(Reactivity.layer)),
  disabledAssetListLayer,
  Layer.mock(AssetLibraryActions, {}),
  Layer.mock(PackageContents, {}),
  Layer.mock(RenameAsset, {}),
  Layer.mock(DeleteAssets, {}),
);

it.effect("renders filenames and localized file sizes in Effect HTML", () =>
  Effect.gen(function* () {
    const play = yield* HtmlPlay.make(AssetTable, { assets, locale: "fr" });
    yield* play
      .expect(HtmlLocator.role("cell", { name: "Guide.pdf" }))
      .toExist();
    yield* play.expect(HtmlLocator.role("cell", { name: "FAQ.txt" })).toExist();
    yield* play.expect(HtmlLocator.role("cell", { name: "8,2 ko" })).toExist();
  }).pipe(Effect.provide(staticRows)),
);

it.effect(
  "opens and dismisses the package file list without selecting an asset",
  () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AssetTable, {
        access: previewExamples[0]!.access,
        locale: "en",
      });
      yield* play.click(
        HtmlLocator.role("button", { name: "Actions: SCORM.zip" }),
      );
      yield* play.click(
        HtmlLocator.role("menuitem", { name: "View contents" }),
      );
      yield* play.expect(Locator.text("imsmanifest.xml")).toExist();
      yield* play.expect(Locator.text("cover.png")).toExist();
      yield* play.click(HtmlLocator.role("button", { name: "Close" }));
      yield* play.expect(Locator.text("cover.png")).toBeAbsent();
      expect(play.root.emitted).toHaveLength(0);
    }).pipe(Effect.provide(Layer.merge(host, previewExamples[0]!.layer))),
);

it.effect.each(["partial", "lost response"])(
  "reconciles optimistic bulk delete after %s",
  (outcome) =>
    Effect.gen(function* () {
      const removed = {
        ...assets[0]!,
        id: "6f0dac0c-af27-4830-ba7a-24110ef16a0a",
      };
      const kept = {
        ...assets[1]!,
        id: "8b926c4e-5137-4ad4-8406-bf855fed5eea",
      };
      let items = [removed, kept];
      const release = yield* Deferred.make<void>();
      const layer = Layer.mergeAll(
        Layer.mock(AssetLibraryActions, {}),
        Layer.mock(PackageContents, {}),
        Layer.mock(RenameAsset, {}),
        AssetList.toLayer(() =>
          Effect.sync(() => ({
            items,
            stats: { assetCount: items.length, storageUsedBytes: 0 },
          })),
        ),
        DeleteAssets.toLayer(({ payload, scopeKey }) =>
          Effect.gen(function* () {
            expect(scopeKey).toBe("org");
            expect(new Set(payload.ids)).toEqual(
              new Set([removed.id, kept.id]),
            );
            yield* Deferred.await(release);
            items = [kept];
            if (outcome === "lost response")
              return yield* new HttpApiError.InternalServerError();
            return {
              deletedIds: [removed.id],
              failures: [{ id: kept.id, reason: "in_use" as const }],
            };
          }),
        ),
      );
      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(AssetTable, {
          access: { scopeKey: "org", permissions: ["list", "delete"] },
        });
        const cell = (name: string) => HtmlLocator.role("cell", { name });
        yield* play.click(
          HtmlLocator.role("checkbox", {
            name: "Select all rows on this page",
          }),
        );
        yield* play.click(HtmlLocator.role("menuitem", { name: "Selected 2" }));
        yield* play.click(
          HtmlLocator.role("menuitem", { name: "Delete selected" }),
        );
        yield* play.expect(cell(removed.name)).toBeAbsent();
        yield* play.expect(cell(kept.name)).toBeAbsent();
        yield* Deferred.succeed(release, undefined);
        yield* play.expect(HtmlLocator.role("alert")).toExist();
        expect(
          play.root.entry(AssetList, { scopeKey: "org", showFiles: false })
            ?.view,
        ).toMatchObject({ value: { items: [kept] } });
        yield* play.expect(cell(removed.name)).toBeAbsent();
        yield* play.expect(cell(kept.name)).toExist();
      }).pipe(Effect.provide(layer));
    }).pipe(Effect.provide(host)),
);

it.effect("routes row actions to the host with the asset ID", () =>
  Effect.gen(function* () {
    const play = yield* HtmlPlay.make(AssetTable, {
      assets: assets.slice(1, 2),
      locale: "en",
      actions: ["edit"],
    });
    yield* play.click(
      HtmlLocator.role("button", { name: "Actions: Logo.png" }),
    );
    yield* play.click(HtmlLocator.role("menuitem", { name: "Edit" }));
    expect(play.root.emitted).toContainEqual(
      AssetTableEvents.ActionRequested({ action: "edit", assetId: "2" }),
    );
  }).pipe(Effect.provide(staticRows)),
);

it.effect("offers built-in actions only on rows with valid URLs", () =>
  Effect.gen(function* () {
    const play = yield* HtmlPlay.make(AssetTable, { assets, locale: "en" });
    yield* play
      .expect(HtmlLocator.role("button", { name: "Actions: Guide.pdf" }))
      .toBeAbsent();
    yield* play.click(
      HtmlLocator.role("button", { name: "Actions: Logo.png" }),
    );
    yield* play
      .expect(HtmlLocator.role("menuitem", { name: "Copy link" }))
      .toExist();
    yield* play
      .expect(HtmlLocator.role("menuitem", { name: "Preview" }))
      .toBeAbsent();
  }).pipe(Effect.provide(staticRows)),
);

it.effect("stages files dropped on the table for review", () =>
  Effect.gen(function* () {
    const play = yield* HtmlPlay.make(AssetTable, {
      access: { scopeKey: "test", permissions: ["create"] },
      showUploadTrigger: false,
    });
    yield* play
      .expect(HtmlLocator.role("button", { name: "Upload" }))
      .toBeAbsent();
    yield* play.drop(Locator.text("No assets found."), {
      files: [
        new File(["one"], "One.pdf", { type: "application/pdf" }),
        new File(["two"], "Two.pdf", { type: "application/pdf" }),
      ],
    });
    yield* play
      .expect(HtmlLocator.role("dialog", { name: "Upload files" }))
      .toExist();
    yield* play.expect(Locator.text("One.pdf")).toExist();
    yield* play.expect(Locator.text("Two.pdf")).toExist();
  }).pipe(Effect.provide(staticRows)),
);

it.effect(
  "keeps the rename draft after a failed save and refreshes on retry",
  () => {
    const asset = { ...assets[1]!, id: "6f0dac0c-af27-4830-ba7a-24110ef16a0a" };
    let name = asset.name;
    const attempts: string[] = [];
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AssetTable, {
        access: { scopeKey: "test", permissions: ["list", "rename", "create"] },
      });
      const field = HtmlLocator.role("textbox", { name: "Name" });
      const dialog = HtmlLocator.role("dialog", { name: "Edit" });
      const openEdit = Effect.gen(function* () {
        yield* play.click(
          HtmlLocator.role("button", { name: `Actions: ${name}` }),
        );
        yield* play
          .expect(HtmlLocator.role("menuitem", { name: "Replace" }))
          .toBeAbsent();
        yield* play.click(HtmlLocator.role("menuitem", { name: "Edit" }));
      });

      yield* openEdit;
      yield* play.submit(field);
      yield* play.expect(dialog).toBeAbsent();
      expect(attempts).toEqual([]);

      yield* openEdit;
      yield* play.type(field, "  Updated.png  ");
      yield* play.submit(field);
      yield* play.expect(HtmlLocator.role("alert")).toExist();
      yield* play.expect(field).toHaveValue("  Updated.png  ");
      yield* play.submit(field);
      yield* play.expect(dialog).toBeAbsent();
      yield* play
        .expect(HtmlLocator.role("cell", { name: "Updated.png" }))
        .toExist();
      expect(attempts).toEqual(["Updated.png", "Updated.png"]);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          host,
          Query.layer().pipe(Layer.provide(Reactivity.layer)),
          AssetList.toLayer(() =>
            Effect.sync(() => ({
              items: [{ ...asset, name }],
              stats: { assetCount: 1, storageUsedBytes: asset.byteSize },
            })),
          ),
          Layer.mock(AssetLibraryActions, {}),
          Layer.mock(PackageContents, {}),
          Layer.mock(DeleteAssets, {}),
          RenameAsset.toLayer(({ assetId: id, payload: { name: nextName } }) =>
            Effect.suspend(() => {
              expect(id).toBe(asset.id);
              attempts.push(nextName);
              if (attempts.length === 1)
                return Effect.fail(new HttpApiError.Forbidden());
              name = nextName;
              return Effect.void;
            }),
          ),
        ),
      ),
    );
  },
);
