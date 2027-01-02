---
"@krak-stack/registry": patch
---

Use typed UiHttpApi queries for event reporting and asset browsing. React and Effect UI asset tables now share optimistic rename and delete commands that reconcile partial failures and refresh filtered lists in the affected scope. Use the cache provided by `assetLibraryLayer`, migrate `deleteAssets(ids)` to `DeleteAssets.make({ scopeKey, payload: { ids } })` and handle typed endpoint errors in views.

The standalone `PublishAsset` command was removed. Use the connected upload workflow or run `publishAsset({ ...target, scopeKey }, onMalwareCheck)` with the upload's original scope. Successful publication refreshes only that scope's lists.

For custom `AssetLibraryActions` integrations, replace `rename`, `remove`, and `packageContents` with `RenameAsset`, `DeleteAssets`, and `PackageContents`. Pass named fields to `upload({ file, progress, scopeKey, replaceId, zipMode })` and keep the scope on the staged upload. `AssetList.get` now returns the server page; use `visibleAssetPage` to hide file links in custom views.

Pass `locale` and `dataById` to the connected `EventsTable` and `SessionDetails` views instead of including them in query arguments or results. Handle typed HTTP errors in custom query layers and views.
