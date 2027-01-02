import { expect, it } from "@effect/vitest";
import { Deferred, Effect, Layer } from "effect";
import { HttpApiError } from "effect/http-api";
import { HtmlLocator, HtmlScene, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import * as m from "@/paraglide/messages";
import {
  DeleteExample,
  EditExample,
  ExampleDetail,
  ListExamples,
} from "../index";
import { ExampleTable } from "./table";

it.effect("rolls back a failed edit while a second edit is still pending", () =>
  Effect.gen(function* () {
    const rows = ["First", "Second"].map((name) => ({
      id: name,
      name,
      userId: "user",
      description: null,
      active: false,
      createdAt: new Date(0),
      updatedAt: new Date(0),
    }));
    const first = yield* Deferred.make<void>();
    const second = yield* Deferred.make<void>();
    const layer = Layer.mergeAll(
      TestHost.layer(),
      ListExamples.toLayer(() => Effect.sync(() => [...rows])),
      Layer.mock(DeleteExample, {}),
      EditExample.toLayer(({ id }) =>
        Effect.gen(function* () {
          if (id === "First") {
            yield* Deferred.await(first);
            return yield* new HttpApiError.Unauthorized();
          }
          yield* Deferred.await(second);
          const updated = {
            ...rows[1]!,
            active: true,
            updatedAt: new Date(100),
          };
          rows[1] = updated;
          return updated;
        }),
      ),
    );
    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ExampleTable, { scopeKey: "one" });
      const toggle = (id: string) =>
        HtmlLocator.role("button", {
          name: `${m.agent_example_toggle()}: ${id}`,
        });
      yield* play.click(toggle("First"));
      yield* play.click(toggle("Second"));
      yield* play
        .expect(toggle("First"))
        .toHaveAttribute("aria-pressed", "true");
      yield* play
        .expect(toggle("Second"))
        .toHaveAttribute("aria-pressed", "true");
      yield* Deferred.succeed(first, undefined);
      yield* play.expect(HtmlLocator.role("alert")).toExist();
      yield* play
        .expect(toggle("First"))
        .toHaveAttribute("aria-pressed", "false");
      yield* play
        .expect(toggle("Second"))
        .toHaveAttribute("aria-pressed", "true");
      yield* Deferred.succeed(second, undefined);
      yield* play
        .expect(toggle("Second"))
        .toHaveAttribute("aria-pressed", "true");
      expect(
        play.root.entry(ExampleDetail, { scopeKey: "one", id: "Second" })
          ?.stored,
      ).toMatchObject({
        _tag: "Success",
        value: { active: true, updatedAt: new Date(100) },
      });
      expect(
        play.root.entry(ExampleDetail, { scopeKey: "two", id: "Second" }),
      ).toBeUndefined();
    }).pipe(Effect.provide(layer));
  }),
);

it.effect("drops previous rows when the authenticated scope changes", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ExampleTable, { scopeKey: "first" });
    const previousRow = HtmlLocator.role("cell", { name: "First account" });
    const nextRow = HtmlLocator.role("cell", { name: "Second account" });
    const row = {
      id: "example",
      userId: "first-user",
      name: "First account",
      description: null,
      active: true,
      createdAt: new Date(0),
      updatedAt: new Date(0),
    };

    scene.loaded("examples", [row]);
    scene.expect(previousRow).toExist();
    scene.props({ scopeKey: "second" });
    scene.expect(previousRow).toBeAbsent();
    scene.loaded("examples", [
      { ...row, userId: "second-user", name: "Second account" },
    ]);
    scene.expect(nextRow).toExist();
  }),
);
