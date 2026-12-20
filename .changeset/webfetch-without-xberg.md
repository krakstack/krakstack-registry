---
"@krak-stack/registry": patch
---

Remove the Xberg dependency from Web Fetch. The toolkit now streams bounded source text with Effect, prefers Markdown when available, and returns HTML and XHTML as source instead of converting them. PDF, PNG, JPEG, GIF, and WebP are passed as file attachments to compatible model adapters. SVG is returned as source text. Assets still requires Xberg.

Check attachment signatures before forwarding files, and set `allowAttachments: false` when using an adapter that accepts only text tool results. The Agent keeps attachment summaries instead of file bytes in the history it returns to clients.
