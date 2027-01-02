---
"@krak-stack/registry": patch
---

Replace `httpapi-adapter`, `httpapi-cli` and `httpapi-toolkit` with `@krak-stack/httpapi-adapters`. Move imports from the `@krak-stack/registry/httpapi/*` subpaths to `@krak-stack/registry/httpapi-adapters`. Use `Cli.fromHttpApi()` and `Toolkit.fromHttpApi()` in place of `makeHttpApiCli()` and `makeHttpApiToolkit()`. The options and return values are unchanged.

Bind selected HttpApi operations to generated client functions at startup so CLI and toolkit calls no longer scan the client for each request.

Use `Mcp.fromHttpApi()` to register the selected tools with an application-provided Effect MCP server. MCP calls do not enforce agent approval prompts. Restrict the exposed operations and authorize calls in the application.

Preserve `null` returned by `transformResult` when redacting tool results. Keep CLI payload fields named `body` alongside their sibling fields.
