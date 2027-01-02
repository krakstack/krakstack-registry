# Effect UI HTML

Read alongside [AGENTS.md](AGENTS.md). These rules apply to `effect/ui` and `effect/ui/html` code.

## Component registries

- Select HTML-compatible components and keep React primitives out of HTML views.
- Check EffectCN before building a control. For shadcn, configure `@effectcn` as `https://www.effectcn.com/r/{name}.json` in `components.json`. Install the matching item (for example, `@effectcn/button`) and import it from the configured location.
- Use `effect/ui/kit` for headless behavior and EffectCN for matching styled parts. For example, inside `Menu` use `MenuList(h, menu)` instead of rebuilding `menu.list(h.div)`. Keep custom rendering when a part cannot express the required behavior. Avoid pass-through wrappers.

## Components and state

- Every endpoint-backed Effect UI read must use `UiHttpApi.QueryService` and every mutation must use `UiHttpApi.CommandService`. Define one binding per endpoint and reuse it across views, including React views using the Effect UI adapter. Derive inputs, results and errors from the endpoint. Use `args` and `request` to add client-only fields such as cache scope keys without sending them.
- Keep drafts and interaction state in the model. Format results and localize typed errors in the view. Map outcomes to component messages with `Command.match`. Reserve custom commands for local operations and workflows that cannot be one endpoint binding, such as coordinating browser file transfers and consuming streaming progress.
- For predictable changes, declare immutable `optimistic` patches on the command. Target exact scoped entries and let the cache roll back failures. Queue conflicting writes by scope and entity. Use `writes` for complete authoritative results and `invalidates` for other affected entries. A patch already invalidates its target. Reconcile partial failures by refetching. Never invent server IDs, permissions, or scan verdicts.
- Verify pending, failed and overlapping mutations with a mounted cache. Check that unrelated sessions and filtered results remain isolated. Follow [React client guidance](AGENTS.react.md#client-atoms-and-mutations) for standalone Atom clients.
- Follow the [shared service layout](AGENTS.md#services). Put queries, commands, and layers in `client/index.ts` when shared, or `client/effect-ui/index.ts` for separate integrations. Provide the browser layer at the app root, using the project’s configured dependencies.

## Routes and hydration

- When using Effect UI routing, define URL patterns and schemas with `Route.make` and compose them with `Route.union`. Share the typed route table between browser navigation and server rendering.
- For SSR, render with `HtmlServer` and hydrate the same root with `HtmlHydrate` and its server-provided state. Use `BrowserHost.mount` for client-only roots. Keep browser-only services at the browser composition boundary.

## DevTools

- When Effect UI DevTools are configured, reuse the project's server and confirm the connection with `list_sessions`. Keep dispatch disabled by default, the server loopback-only, and instrumentation out of production builds. Match the DevTools version to the installed Effect version.
- Keep secrets out of recorded state and messages; use `Schema.Redacted` for sensitive fields that must be represented in schemas. DevTools recording filters are not redaction.

## Testing

- Prefer `HtmlScene` from `effect/ui/html/testing` for focused component interactions. Drive the rendered view and assert visible outcomes, emitted events, or requested commands; supply command and query results directly.
- Use `HtmlPlay` from `effect/ui/html/testing` with `TestHost` from `effect/ui/testing` for mounted flows that exercise child components, commands, or queries. Provide fresh test layers for dependencies.
- Scene and Play run without a browser. They do not verify browser layout, scrolling, or native pointer behavior.
