---
"@krak-stack/registry": patch
---

Configure Assets with `Assets.layerWith({ scanners, processor })` or `Assets.layerWithoutMigrations({ scanners, processor })`. Both options are optional; `Assets.layer` provides storage without scanning or indexing. Explicitly pass `XbergProcessing.layer` to retain Xberg indexing, or use `DoclingProcessing.layerWith({ baseUrl })` to populate the same search index with Docling Serve. Web Fetch and applications that read original assets can share the `file-content` library for bounded text, PDFs, and images.

Configure malware scanning independently through `AssetScanner`. Use the ClamAV adapter or provide multiple scanner layers without changing the upload workflow. Every configured scanner must return a clean verdict before publication.
