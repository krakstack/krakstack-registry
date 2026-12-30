# React

Read alongside [AGENTS.md](AGENTS.md). These rules apply to React code.

## Components and state

- Prefer installed shadcn/ui primitives over custom controls. Use the location configured by `components.json`.
- Keep component-only state local and read or update shared Effect Atom state through `@effect/atom-react` hooks such as `useAtomValue` and `useAtomSet`. Do not mirror query results in React state.

## Client atoms and mutations

- Follow the [shared service layout](AGENTS.md#services). Define server queries and mutations in `atom.ts` beside the React client using Effect Atom. Use the application’s `AtomHttpApi` client.
- Wrap a query with `Atom.optimistic(queryAtom)` when previous successful or provisional data should remain visible during refresh.
- Use `Atom.optimisticFn(...)` for create, update, and delete operations when the client can predict the result safely. It applies an optimistic update and rolls it back on failure. In this case, wire forms to the optimistic mutation rather than directly to `{Project}ApiClient.mutation(...)`.
- Use a plain mutation when the client cannot safely predict the result, such as for imports, generated results, complex server transformations, or destructive operations with unknown side effects.
- Invalidate affected queries after a successful mutation to reconcile with authoritative server data. Keep invalidation policy beside the mutation definition rather than repeating it in form submit handlers when practical.
- For paginated, filtered, sorted, or localized queries, do not guess which cached results a mutation affects. Scope optimistic updates to an explicit query instance, or use a canonical entity store when updates must appear across every query.

## TanStack Start and Router

- In TanStack Start apps, follow the router’s file naming conventions in `src/routes/` and let the router generate `src/routeTree.gen.ts`.

## Testing

- Use Playwright selectively for critical React journeys that need a real browser or frontend-to-API integration. Keep browser specs in `e2e/*.spec.ts` and lower-level edge cases in Vitest.
- Use the project's Playwright command to target the affected spec or test name. Reserve the full suite for broad changes, insufficient focused coverage, or explicit requests.
- Diagnose failures with traces or screenshots. Do not weaken assertions, add arbitrary sleeps, or increase timeouts without investigating.
