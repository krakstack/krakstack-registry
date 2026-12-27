---
"@krak-stack/registry": patch
---

Accept Effect bucket bindings through `AssetStorage.layer` without S3 credentials. Pair native Worker storage with its transfer handler via `makeR2Binding`. PUT tokens are now consumed before writing; request a fresh upload after a failed transfer.

Expose shared SQL capabilities, replayable migrations, `FileStorage` and `FileTransfers` as independent registry imports. Use `/file-storage` for Effect bucket bindings, private filesystem storage and memory, `/file-storage/s3` or `/file-storage/r2` for provider adapters, and `/file-transfers` for expiring URLs.

Use `/assets/bound` for bundles without S3. Transfer tokens bind to a bucket ID, route and method. Run PUT handlers outside SQL transactions. Storage errors use the `FileStorageError` tag, also exported as `AssetStorageError` from Assets. MySQL migrations require named locks.
