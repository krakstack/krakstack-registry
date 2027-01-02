import {
  Context,
  Effect,
  Schema,
  Struct,
  type ManagedRuntime,
  Layer,
} from "effect";
import type { Sse } from "effect/encoding";
import { AsyncResult, Reactivity } from "effect/reactivity";
import { HttpApiError } from "effect/http-api";
import { AssetsApi } from "../api.group.js";
import {
  AssetIdsPayloadSchema,
  AssetParamsSchema,
  AssetRenamePayloadSchema,
  type AssetUploadTargetSchema,
} from "../api.schema.js";
import { AssetsClient } from "./index.js";
import { Component, Query, UiHttpApi, UiSchema, View } from "effect/ui";
import {
  AssetListQuerySchema,
  AssetListSchema,
  AssetPermissionSchema,
  type ZipMode,
} from "../schema.js";

export {
  AssetListItemSchema,
  AssetListQuerySchema,
  AssetListSchema,
  AssetStatsSchema,
} from "../schema.js";

export const AssetLibraryAccessSchema = Schema.Struct({
  scopeKey: Schema.NonEmptyString,
  permissions: Schema.Array(AssetPermissionSchema),
}).annotate({ identifier: "AssetLibraryAccess" });
export type AssetLibraryAccess = typeof AssetLibraryAccessSchema.Type;

export const AssetListArgsSchema = Schema.Struct({
  ...AssetListQuerySchema.fields,
  scopeKey: Schema.NonEmptyString,
  showFiles: Schema.Boolean,
}).annotate({ identifier: "AssetListArgs" });
export type AssetListArgs = typeof AssetListArgsSchema.Type;

const target = {
  api: AssetsApi,
  client: AssetsClient,
  group: "assets",
} as const;
const scopeKey = AssetListArgsSchema.fields.scopeKey;

const filteredLists = (scope: string) => [
  `@krak-stack/assets/filtered:${scope}`,
];
const unfilteredLists = (scope: string) => [`@krak-stack/assets/list:${scope}`];

export const refreshPublishedAssets = (scope: string) =>
  Reactivity.invalidate([...unfilteredLists(scope), ...filteredLists(scope)]);

export class AssetList extends UiHttpApi.QueryService<AssetList>()(
  "@krak-stack/assets/AssetList",
  {
    ...target,
    endpoint: "list",
    args: AssetListArgsSchema,
    request: (args) => ({
      query: Struct.omit(args, ["scopeKey", "showFiles"]),
    }),
    reactivityKeys: ({ scopeKey, search, kind }) =>
      search === undefined && kind === undefined
        ? unfilteredLists(scopeKey)
        : filteredLists(scopeKey),
    staleTime: "30 seconds",
  },
) {}

// Search membership, ordering and aggregate totals come from the server.
// Refresh on every exit: a lost response can follow a committed mutation.
const refreshFilteredLists = <
  Args extends { readonly scopeKey: string },
  A,
  E,
  R,
>(
  run: (args: Args) => Effect.Effect<A, E, R>,
) =>
  Effect.map(
    Reactivity.Reactivity,
    (reactivity) => (args: Args) =>
      run(args).pipe(
        Effect.ensuring(reactivity.invalidate(filteredLists(args.scopeKey))),
      ),
  );

export const disabledAssetListLayer = AssetList.toLayer(() =>
  Effect.fail(new HttpApiError.Forbidden()),
);

export class PackageContents extends UiHttpApi.QueryService<PackageContents>()(
  "@krak-stack/assets/PackageContents",
  {
    ...target,
    endpoint: "packageContents",
    args: {
      ...AssetParamsSchema.fields,
      scopeKey,
      version: Schema.Int,
      attempt: Schema.Int,
    },
    request: ({ assetId }) => ({ params: { assetId } }),
    staleTime: 0,
    idleTimeToLive: 0,
  },
) {}

// A grant change can switch between these entries during a run. Patches also
// invalidate the exact entries on settlement, including partial failures.
type Page = typeof AssetList.success.Type;
const patchLibrary = (
  scopeKey: string,
  update: (items: Page["items"]) => Page["items"],
) =>
  [false, true].map((showFiles) =>
    AssetList.patch({ scopeKey, showFiles }, (page) => ({
      ...page,
      items: update(page.items),
    })),
  );

export class RenameAsset extends UiHttpApi.CommandService<RenameAsset>()(
  "@krak-stack/assets/RenameAsset",
  {
    ...target,
    endpoint: "renameAsset",
    args: {
      scopeKey,
      ...AssetParamsSchema.fields,
      payload: AssetRenamePayloadSchema,
    },
    request: ({ assetId, payload }) => ({ params: { assetId }, payload }),
    mode: "queue",
    runGroup: ["scopeKey", "assetId"],
    optimistic: ({ scopeKey, assetId, payload }) =>
      patchLibrary(scopeKey, (items) =>
        items.map((item) =>
          item.id === assetId ? { ...item, name: payload.name } : item,
        ),
      ),
  },
) {
  static override readonly layer: Layer.Layer<
    RenameAsset,
    never,
    AssetsClient
  > = this.toLayer(Effect.flatMap(this, refreshFilteredLists)).pipe(
    Layer.provide([super.layer, Reactivity.layer]),
  );
}

export class DeleteAssets extends UiHttpApi.CommandService<DeleteAssets>()(
  "@krak-stack/assets/DeleteAssets",
  {
    ...target,
    endpoint: "deleteAssets",
    args: { scopeKey, payload: AssetIdsPayloadSchema },
    request: ({ payload }) => ({ payload }),
    mode: "queue",
    runGroup: ["scopeKey"],
    optimistic: ({ scopeKey, payload }) => {
      const deleted = new Set(payload.ids);
      return patchLibrary(scopeKey, (items) =>
        items.filter(({ id }) => !deleted.has(id)),
      );
    },
  },
) {
  static override readonly layer: Layer.Layer<
    DeleteAssets,
    never,
    AssetsClient
  > = this.toLayer(Effect.flatMap(this, refreshFilteredLists)).pipe(
    Layer.provide([super.layer, Reactivity.layer]),
  );
}

export const visibleAssetPage = (page: Page, showFiles: boolean): Page =>
  showFiles
    ? page
    : { ...page, items: page.items.map((item) => Struct.omit(item, ["url"])) };

export const assetListArgs = (
  scopeKey: string,
  permissions: AssetLibraryAccess["permissions"],
  query: typeof AssetListQuerySchema.Type = {},
): AssetListArgs | undefined =>
  permissions.includes("list")
    ? { ...query, scopeKey, showFiles: permissions.includes("read") }
    : undefined;

export const assetLibraryQuery = <Props>(
  getAccess: (props: Props) => AssetLibraryAccess | undefined,
) => ({
  query: AssetList,
  dropPrevious: true,
  args: ({ props }: { props: Props }) => {
    const access = getAccess(props);
    return access && assetListArgs(access.scopeKey, access.permissions);
  },
});

export const AssetLibraryPropsSchema = Schema.Struct({
  access: AssetLibraryAccessSchema,
}).annotate({ identifier: "AssetLibraryModelProps" });

export const AssetLibrarySnapshot = Schema.Struct({
  data: Schema.NullOr(AssetListSchema),
  status: Schema.Literals(["idle", "loading", "ready", "failed"]),
}).annotate({ identifier: "AssetLibrarySnapshot" });
export const AssetLibraryMessage = UiSchema.TaggedEnum({
  LibraryChanged: { library: AssetLibrarySnapshot },
}).annotate({ identifier: "AssetLibraryMessage" });
export const emptyAssetLibrary = { data: null, status: "idle" } as const;

export const assetLibrarySnapshot = (
  result: AsyncResult.AsyncResult<typeof AssetListSchema.Type, unknown>,
): typeof AssetLibrarySnapshot.Type =>
  AsyncResult.isSuccess(result)
    ? { data: result.value, status: "ready" }
    : {
        data: null,
        status: AsyncResult.isFailure(result) ? "failed" : "loading",
      };

export const libraryQuery = (
  result: AsyncResult.AsyncResult<typeof AssetListSchema.Type, unknown>,
) =>
  AssetLibraryMessage.LibraryChanged({ library: assetLibrarySnapshot(result) });

export const assetLibraryOptions = {
  name: "AssetLibraryView",
  props: Schema.Struct({
    access: Schema.optionalKey(AssetLibraryAccessSchema),
  }),
  model: Schema.Null,
  message: Schema.Never,
  restore: false,
  queries: {
    library: assetLibraryQuery(
      (props: { access?: AssetLibraryAccess }) => props.access,
    ),
  },
} as const;

export const assetLibraryBehaviours = {
  init: () => null,
  update: () => null,
};

// Keep the state-based model for consumers of the existing /queries export.
const options = {
  ...assetLibraryOptions,
  name: "AssetLibraryModel",
  props: AssetLibraryPropsSchema,
  model: AssetLibrarySnapshot,
  message: AssetLibraryMessage,
  queries: {
    library: {
      ...assetLibraryOptions.queries.library,
      onChange: libraryQuery,
    },
  },
} as const;
const definition = Component.define(options);
export const AssetLibraryModel = definition.make({
  init: () => emptyAssetLibrary,
  update: definition.update({
    LibraryChanged: ($, { library }) =>
      library.data
        ? {
            ...library,
            data: visibleAssetPage(
              library.data,
              $.props.access.permissions.includes("read"),
            ),
          }
        : library,
  }),
  view: () => View.text(""),
});

export const AssetUploadTransportMessages = {
  en: {
    rejected: "The file did not pass the security scan.",
    failed: "The file could not be published.",
  },
  fr: {
    rejected: "Le fichier n’a pas passé l’analyse de sécurité.",
    failed: "Impossible de publier le fichier.",
  },
};

export type AssetStagedUpload = typeof AssetUploadTargetSchema.Type &
  Pick<AssetListArgs, "scopeKey">;
export type AssetPublicationResult =
  | { readonly status: "published"; readonly assetId: string }
  | { readonly status: "rejected"; readonly reason: "rejected" | "failed" };
export type AssetDeleteReport = typeof DeleteAssets.success.Type;
type AssetActionError = Error | "unavailable";

/** The host supplies an authenticated transport. The UI owns query and mutation state. */
export class AssetLibraryActions extends Context.Service<
  AssetLibraryActions,
  {
    readonly upload: (input: {
      readonly file: File;
      readonly progress: (percent: number) => void;
      readonly scopeKey: string;
      readonly replaceId?: string | undefined;
      readonly zipMode?: ZipMode | undefined;
    }) => Effect.Effect<AssetStagedUpload, AssetActionError>;
    readonly publish: (
      upload: AssetStagedUpload,
      onMalwareCheck?: () => void,
    ) => Effect.Effect<
      AssetPublicationResult,
      AssetActionError | Sse.Retry,
      Reactivity.Reactivity
    >;
  }
>()("@krak-stack/assets/AssetLibraryActions") {}

export type AssetLibraryRuntime = {
  readonly layer: Layer.Layer<
    | AssetList
    | PackageContents
    | RenameAsset
    | DeleteAssets
    | AssetLibraryActions
    | Reactivity.Reactivity
    | Query.Cache
  >;
  readonly runPromise: ManagedRuntime.ManagedRuntime<
    AssetLibraryActions | Reactivity.Reactivity,
    never
  >["runPromise"];
};
