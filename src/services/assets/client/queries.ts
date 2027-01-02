import { Layer } from "effect";
import { Reactivity } from "effect/reactivity";
import { Query } from "effect/ui";
import { AssetList } from "./library.js";
export {
  AssetList,
  PackageContents,
  visibleAssetPage,
  AssetListArgsSchema,
  AssetLibraryModel,
  assetListArgs,
} from "./library.js";
export type {
  AssetListArgs,
  AssetLibraryAccess,
  AssetLibraryRuntime,
} from "./library.js";

export const assetListLayer = Layer.merge(AssetList.layer, Query.layer()).pipe(
  Layer.provideMerge(Reactivity.layer),
);
