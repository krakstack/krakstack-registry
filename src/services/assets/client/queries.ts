import { Effect, Struct } from "effect";
import { AssetsClient } from "./index.js";
import { AssetList } from "./library.js";
export {
  AssetList,
  AssetListArgsSchema,
  AssetLibraryModel,
  assetListArgs,
} from "./library.js";
export type {
  AssetListArgs,
  AssetLibraryAccess,
  AssetLibraryRuntime,
} from "./library.js";

export const assetListLayer = AssetList.toLayer(
  Effect.gen(function* () {
    const client = yield* AssetsClient;
    return (args) =>
      client.assets.list({ query: Struct.omit(args, ["scopeKey", "showFiles"]) }).pipe(
        Effect.mapError((error) =>
          error._tag === "Unauthorized"
            ? "unauthorized"
            : error._tag === "Forbidden"
              ? "forbidden"
              : "unavailable",
        ),
        Effect.map((page) =>
          args.showFiles
            ? page
            : {
                ...page,
                items: page.items.map((item) => Struct.omit(item, ["url"])),
              },
        ),
      );
  }),
);
