---
"@krak-stack/registry": patch
---

Let bundlers remove unused provider schemas and share common modules across registry entry points to reduce package and application size.

Isolate CNPG connection helpers from resource imports and omit private declarations that are unreachable from package exports.

Use the existing `cn` peer for Tailwind class merging and remove the direct `tailwind-merge` dependency.

All runtime dependencies are now optional peers. When upgrading, install the peers your imports use explicitly, including `lucide` for Effect UI icons, `bowser` for server-side Events, `web-vitals` for Web Vitals, and the Tiptap packages for rich text.
