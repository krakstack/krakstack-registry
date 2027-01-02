// @vitest-environment jsdom

import { RegistryContext } from "@effect/atom-react";
import { renderHook } from "@testing-library/react";
import { createElement } from "react";
import { expect, it } from "@effect/vitest";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { Effect } from "effect";
import { vi } from "vitest";
import {
  allExamplesAtom,
  createExampleAtom,
  deleteExampleAtom,
  updateExampleAtom,
  useExampleMutation,
} from "./atom";

// Fetch and jsdom use different ArrayBuffer constructors.
const json = (value: unknown, init?: ResponseInit) => {
  const response = Response.json(value, init);
  response.arrayBuffer = async () =>
    Uint8Array.from(new TextEncoder().encode(await response.text())).buffer;
  return response;
};

const row = {
  id: "shared",
  userId: "user",
  name: "Original",
  description: "Text",
  active: true,
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

it.live.each(["first", "second"])(
  "isolates concurrent creates across scopes when the second responds first and the %s succeeds",
  (winner) =>
    Effect.gen(function* () {
      const registry = AtomRegistry.make();
      const first = allExamplesAtom("one");
      const second = allExamplesAtom("two");
      const older = Promise.withResolvers<Response>();
      const newer = Promise.withResolvers<Response>();
      const requests = [older, newer];
      const hook = renderHook(
        () => ({
          one: useExampleMutation(createExampleAtom, "one"),
          two: useExampleMutation(createExampleAtom, "two"),
        }),
        {
          wrapper: ({ children }) =>
            createElement(
              RegistryContext.Provider,
              { value: registry },
              children,
            ),
        },
      );
      const created = { ...row, id: "generated", name: winner };
      let reads = 0;
      vi.stubGlobal("fetch", (_url: URL, init: RequestInit) => {
        if (init.method === "POST") return requests.shift()?.promise;
        return Promise.resolve(json(++reads <= 2 ? [] : [created]));
      });
      try {
        for (const list of [first, second]) {
          registry.mount(list);
          expect(yield* AtomRegistry.getResult(registry, list)).toEqual([]);
        }
        const one = hook.result.current.one({ payload: { name: "first" } });
        const two = hook.result.current.two({ payload: { name: "second" } });
        expect(reads).toBe(2);
        const failure = json({ _tag: "Unauthorized" }, { status: 401 });
        const success = json(created);
        newer.resolve(winner === "second" ? success : failure);
        const secondExit = yield* Effect.promise(() => two);
        expect(secondExit._tag).toBe(
          winner === "second" ? "Success" : "Failure",
        );
        expect(yield* AtomRegistry.getResult(registry, first)).toEqual([]);
        older.resolve(winner === "first" ? success : failure);
        const firstExit = yield* Effect.promise(() => one);
        const [accepted, rejected] =
          winner === "first"
            ? [firstExit, secondExit]
            : [secondExit, firstExit];
        expect(yield* accepted).toEqual(created);
        expect((yield* Effect.flip(rejected))._tag).toBe("Unauthorized");
        const refreshed = winner === "first" ? first : second;
        const untouched = winner === "first" ? second : first;
        yield* Effect.promise(() =>
          vi.waitFor(() => {
            expect(
              AsyncResult.getOrElse(registry.get(refreshed), () => null),
            ).toEqual([created]);
          }),
        );
        expect(yield* AtomRegistry.getResult(registry, untouched)).toEqual([]);
        expect(reads).toBe(3);
      } finally {
        hook.unmount();
        registry.dispose();
        vi.unstubAllGlobals();
      }
    }),
);

it.live.each(["older fails", "newer fails", "both succeed"])(
  "reconciles overlapping edits when the newer response arrives first (%s)",
  (outcome) =>
    Effect.gen(function* () {
      const registry = AtomRegistry.make();
      const list = allExamplesAtom("one");
      const older = Promise.withResolvers<Response>();
      const newer = Promise.withResolvers<Response>();
      const requests = [older, newer];
      const hook = renderHook(
        () => useExampleMutation(updateExampleAtom, "one"),
        {
          wrapper: ({ children }) =>
            createElement(
              RegistryContext.Provider,
              { value: registry },
              children,
            ),
        },
      );
      let saved = row;
      let reads = 0;
      vi.stubGlobal("fetch", (_url: URL, init: RequestInit) => {
        if (init.method === "PATCH") return requests.shift()?.promise;
        reads++;
        return Promise.resolve(json([saved]));
      });
      try {
        registry.mount(list);
        expect(yield* AtomRegistry.getResult(registry, list)).toEqual([row]);
        const edit = (name: string) => {
          const result = hook.result.current({
            params: { id: row.id },
            payload: { name },
          });
          return Effect.flatten(Effect.promise(() => result));
        };
        const current = () =>
          AsyncResult.getOrElse(registry.get(list), () => [])[0]?.name;
        const first = edit("Older");
        expect(current()).toBe("Older");
        const second = edit("Newer");
        expect(current()).toBe("Newer");
        const rejection = json({ _tag: "NotFound" }, { status: 404 });
        const authoritative = {
          ...row,
          name: outcome === "newer fails" ? "Older" : "Newer",
          updatedAt: new Date(1000),
        };
        if (outcome !== "newer fails") {
          saved = authoritative;
          newer.resolve(json(saved));
          expect(yield* second).toEqual(saved);
          expect(current()).toBe("Newer");
          expect(reads).toBe(1);
          if (outcome === "older fails") {
            older.resolve(rejection);
            yield* Effect.flip(first);
          } else {
            const stale = { ...row, name: "Older", updatedAt: new Date(500) };
            older.resolve(json(stale));
            expect(yield* first).toEqual(stale);
            expect(current()).toBe("Newer");
          }
        } else {
          newer.resolve(rejection);
          yield* Effect.flip(second);
          expect(current()).toBe("Older");
          expect(registry.get(list).waiting).toBe(true);
          expect(reads).toBe(1);
          saved = authoritative;
          older.resolve(json(saved));
          expect(yield* first).toEqual(saved);
        }
        expect(
          yield* AtomRegistry.getResult(registry, list, {
            suspendOnWaiting: true,
          }),
        ).toEqual([authoritative]);
        expect(reads).toBe(2);
      } finally {
        hook.unmount();
        registry.dispose();
        vi.unstubAllGlobals();
      }
    }),
);

it.live(
  "isolates React optimistic edits, rolls back rejection and reconciles deletes",
  () =>
    Effect.gen(function* () {
      const registry = AtomRegistry.make();
      const first = allExamplesAtom("one");
      const other = allExamplesAtom("two");
      const update = updateExampleAtom("one");
      const remove = deleteExampleAtom("one");
      const params = { id: row.id };
      let deleted = false;
      const patch = Promise.withResolvers<Response>();
      vi.stubGlobal("fetch", (_url: URL, init: RequestInit) => {
        if (init.method === "PATCH") return patch.promise;
        if (init.method === "DELETE") {
          deleted = true;
          return Promise.resolve(json(row));
        }
        return Promise.resolve(json(deleted ? [] : [row]));
      });
      try {
        for (const list of [first, other]) {
          registry.mount(list);
          expect(yield* AtomRegistry.getResult(registry, list)).toEqual([row]);
        }
        registry.mount(update);
        registry.set(update, {
          params,
          payload: { active: false, description: null },
        });
        const current = () =>
          AsyncResult.getOrElse(registry.get(first), () => null);
        expect(current()).toEqual([
          { ...row, active: false, description: null },
        ]);
        expect(yield* AtomRegistry.getResult(registry, other)).toEqual([row]);
        patch.resolve(json({ _tag: "NotFound" }, { status: 404 }));
        yield* Effect.flip(
          AtomRegistry.getResult(registry, update, { suspendOnWaiting: true }),
        );
        expect(current()).toEqual([row]);
        registry.mount(remove);
        registry.set(remove, { params });
        expect(current()).toEqual([]);
        yield* AtomRegistry.getResult(registry, remove, {
          suspendOnWaiting: true,
        });
        expect(
          yield* AtomRegistry.getResult(registry, first, {
            suspendOnWaiting: true,
          }),
        ).toEqual([]);
        expect(yield* AtomRegistry.getResult(registry, other)).toEqual([row]);
      } finally {
        registry.dispose();
        vi.unstubAllGlobals();
      }
    }),
);
