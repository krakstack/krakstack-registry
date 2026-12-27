---
"@krak-stack/registry": patch
---

Accept Effect bucket bindings through `AssetStorage.layer` without S3 credentials. Pair native Worker storage with its transfer handler via `makeR2Binding`. PUT tokens are now consumed before writing; request a fresh upload after a failed transfer.

Expose shared SQL capabilities, replayable migrations, object storage, S3 and R2 adapters, and expiring object transfers as independent registry imports. Reuse these in Assets, Events and Webhooks while preserving existing service entry points.

Use `/assets/bound` for bundles without S3. Transfer tokens now bind to a bucket ID, route and method. Reissue outstanding links after deployment and run PUT handlers outside SQL transactions. Assets wraps S3 operation failures in `AssetStorageError`. MySQL migrations require named locks.
