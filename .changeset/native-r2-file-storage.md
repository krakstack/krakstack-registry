---
"@krak-stack/registry": patch
---

Breaking change: `Assets.layer(options)` now requires `FileStorage`. Replace `Assets.layerS3(config, options)` with `Assets.layer(options).pipe(Layer.provide(S3FileStorage.layer(config)))`. Import `S3FileStorage` from `@krak-stack/registry/file-storage/s3`. For rotating credentials, use `S3FileStorage.layerWithCredentials({ bucket })`. Replace `Assets.layerWithoutMigrations()` with `Assets.layer({ migrate: false })`.

Provide `R2FileStorage.layer(env.FILES)` from `@krak-stack/registry/file-storage/r2` for direct transfers through the authenticated Assets API. Both storage adapters have optional peer dependencies.
