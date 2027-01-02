"use client";

import { useMemo } from "react";
import { AsyncResult } from "effect/reactivity";
import { Component } from "effect/ui";
import { React } from "@/lib/effect-ui-adapter/react";
import {
  assetLibraryBehaviours,
  assetLibraryOptions,
  visibleAssetPage,
  assetLibrarySnapshot,
  disabledAssetListLayer,
  emptyAssetLibrary,
  type AssetLibraryAccess,
  type AssetLibraryRuntime,
} from "../library";

export type { AssetLibraryAccess, AssetLibraryRuntime } from "../library";

const AssetLibraryView = React.component(assetLibraryOptions).make(
  assetLibraryBehaviours,
);

const disabled = AssetLibraryView.pipe(
  Component.provide(disabledAssetListLayer),
);

export const useAssetLibrary = (
  runtime?: AssetLibraryRuntime,
  access?: AssetLibraryAccess,
) => {
  const scopeKey = access?.permissions.includes("list")
    ? access.scopeKey
    : undefined;
  const showFiles = access?.permissions.includes("read") ?? false;
  const model = useMemo(
    () =>
      runtime && scopeKey !== undefined
        ? AssetLibraryView.pipe(Component.provide(runtime.layer))
        : disabled,
    [runtime, scopeKey],
  );
  const enabled = runtime !== undefined && scopeKey !== undefined;
  const { queries } = React.useView(
    model,
    enabled && access ? { access } : {},
    {
      instanceKey: JSON.stringify([scopeKey, showFiles]),
    },
  );
  const result = queries?.library;
  return useMemo(
    () =>
      enabled
        ? assetLibrarySnapshot(
            AsyncResult.map(result ?? AsyncResult.initial(), (page) =>
              visibleAssetPage(page, showFiles),
            ),
          )
        : emptyAssetLibrary,
    [enabled, result, showFiles],
  );
};
