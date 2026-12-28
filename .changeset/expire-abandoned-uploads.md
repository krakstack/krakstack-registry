---
"@krak-stack/registry": patch
---

Assets schedules durable cleanup for each new upload after 24 hours. Provide the host workflow engine to `beginUpload` and register `assetUploadScanWorkflowLayer` or `assetWorkflowsLayer`. Keep any existing cleanup schedule until uploads started before the upgrade have expired and been cleaned up.
