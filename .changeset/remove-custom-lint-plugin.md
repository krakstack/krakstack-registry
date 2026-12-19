---
"@krak-stack/registry": patch
---

Remove the anti-slop plugin export and the bundled rules from the `lint-format` registry item. Projects using the plugin should remove its registration and rules from their Oxlint configuration before updating.
