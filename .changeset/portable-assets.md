---
"@krak-stack/registry": patch
---

Support MySQL and SQLite, including D1, alongside PostgreSQL in Assets. Use `Assets.layer({ mode: "direct" })` to upload through the authenticated Assets API with the same Distilled S3 credentials. Presigned uploads remain the default. Pass static credentials or Alchemy’s resolved `Cloudflare.R2.S3Credentials` to `Assets.layerS3(config, options)`.

Set `maxUploadBytes` (default 100 MiB) and `partSize` (5–16 MiB). Both modes support 5 GB via Distilled S3 multipart and Effect SHA-256 per part. Above 100 MiB, configured scanners must support `scanStream`. ClamAV supports streaming with configurable `maxScanBytes` and `timeoutSeconds`, subject to daemon limits. Run migrations 9 and 10 for large files and tagged multipart checksums. Update clients and servers together. Schedule `assets.cleanupExpiredUploads({ organizationId })` for each tenant. Presigned PUTs require `Content-Length` matching the declared file or part size.

Direct previews now stream through Assets with byte ranges. Presigned previews retain signed redirects. Explicit attachment downloads stream in both modes.

Expose `/sql` and `/sql-migrations` for services that share dialect handling and replayable migrations. MySQL migrations require named locks.

Support PostgreSQL, MySQL and transactional SQLite in Events reporting, tracking, Webhooks delivery and receipt handling. Expose scheduled webhook dispatch for short-lived runtimes.
