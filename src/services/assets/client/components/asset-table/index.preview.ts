import { Effect, Layer } from "effect";
import { HttpApiError } from "effect/http-api";
import { Reactivity } from "effect/reactivity";
import { Query } from "effect/ui";
import { assetFileMimeType } from "../../../schema";
import {
  AssetLibraryActions,
  AssetList,
  refreshPublishedAssets,
  RenameAsset,
  DeleteAssets,
  PackageContents,
  type AssetLibraryAccess,
  type AssetListItemSchema,
} from "../../library";

const timestamp = new Date("2026-12-05T12:00:00Z");
export const assets = [
  { id: "1", name: "Guide.pdf", mimeType: "application/pdf", byteSize: 327680 },
  {
    id: "2",
    name: "Logo.png",
    mimeType: "image/png",
    byteSize: 8400,
    url: "/logo192.png",
  },
  {
    id: "3",
    name: "FAQ.txt",
    mimeType: "text/plain",
    byteSize: 780,
    url: "/asset-table-demo.txt",
  },
  {
    id: "4",
    name: "SCORM.zip",
    mimeType: "application/zip",
    isPackage: true,
    byteSize: 5242880,
  },
].map((asset) => ({ ...asset, createdAt: timestamp, updatedAt: timestamp }));

type Row = typeof AssetListItemSchema.Type;
const demoId = (id: number | string) =>
  `00000000-0000-4000-8000-${String(id).padStart(12, "0")}`;

const previewLibraryLayer = (initial: readonly Row[]) =>
  Layer.unwrap(
    Effect.sync(() => {
      let nextId = assets.length + 1;
      const rows = new Map<string, Row>(
        initial.map((asset) => {
          const id = demoId(asset.id);
          return [id, { ...asset, id }];
        }),
      );
      const staged = new WeakMap<object, Row>();
      return Layer.mergeAll(
        Query.layer().pipe(Layer.provideMerge(Reactivity.layer)),
        AssetList.toLayer(() =>
          Effect.sync(() => ({
            items: [...rows.values()],
            stats: {
              assetCount: rows.size,
              storageUsedBytes: [...rows.values()].reduce(
                (total, row) => total + row.byteSize,
                0,
              ),
            },
          })),
        ),
        PackageContents.toLayer(({ assetId: id }) =>
          rows.get(id)?.isPackage
            ? Effect.succeed([
                "imsmanifest.xml",
                "index.html",
                "lessons/introduction.html",
                "lessons/quiz.html",
                "media/images/cover.png",
                "media/intro.mp4",
                "scripts/scorm.js",
              ])
            : Effect.fail(new HttpApiError.Forbidden()),
        ),
        Layer.succeed(AssetLibraryActions, {
          upload: ({ file, progress, scopeKey, replaceId, zipMode }) =>
            Effect.sync(() => {
              const id = replaceId ?? demoId(nextId++);
              const attempt = { assetId: id, scopeKey };
              const now = new Date();
              staged.set(attempt, {
                id,
                name: file.name,
                mimeType: assetFileMimeType(file),
                isPackage: zipMode === "package",
                byteSize: file.size,
                createdAt: rows.get(id)?.createdAt ?? now,
                updatedAt: now,
              });
              progress(100);
              return attempt;
            }),
          publish: (attempt) =>
            Effect.gen(function* () {
              const row = staged.get(attempt);
              if (!row)
                return { status: "rejected", reason: "failed" } as const;
              rows.set(row.id, row);
              staged.delete(attempt);
              yield* refreshPublishedAssets(attempt.scopeKey);
              return { status: "published", assetId: row.id } as const;
            }),
        }),
        RenameAsset.toLayer(({ assetId: id, payload: { name } }) =>
          Effect.sync(() => {
            const row = rows.get(id);
            if (row) rows.set(id, { ...row, name, updatedAt: new Date() });
          }),
        ),
        DeleteAssets.toLayer(({ payload: { ids } }) =>
          Effect.sync(() => ({
            deletedIds: ids.filter((id) => rows.delete(id)),
            failures: [],
          })),
        ),
      );
    }),
  );

export const previewExamples = [
  { key: "populated", initial: assets },
  { key: "empty", initial: [] },
].map(({ key, initial }) => ({
  key,
  access: {
    scopeKey: `asset-table-preview-${key}`,
    permissions: ["list", "read", "create", "update", "delete"],
  } satisfies AssetLibraryAccess,
  layer: previewLibraryLayer(initial),
}));
