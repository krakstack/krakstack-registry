import { expect, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { Filter } from "./html";
import { FilterEvents } from "./index";
import { ColumnFilter, type FilterField } from "./schema";

it.effect(
  "requests changes to standalone filters using caller-supplied fields",
  () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Filter, {
        variant: "icon",
        fields: [
          {
            id: "topic",
            label: "Topic",
            kind: "values",
            options: [{ value: "science", label: "Science" }],
          },
        ],
        filters: [],
      });
      const trigger = HtmlLocator.role("button", { name: "Filters" });
      yield* play.expect(trigger).toHaveAttribute("aria-description", false);
      yield* play.click(trigger);
      yield* play.keydown(
        HtmlLocator.role("menuitem", { name: "Topic" }),
        "ArrowRight",
      );
      yield* play
        .expect(HtmlLocator.role("menuitem", { name: "Clear" }))
        .toBeAbsent();
      const science = HtmlLocator.role("menuitemcheckbox", { name: "Science" });
      yield* play.click(science);
      expect(play.root.emitted).toContainEqual(
        FilterEvents.Changed({
          id: "topic",
          filter: { id: "topic", kind: "values", values: ["science"] },
        }),
      );
      yield* play.expect(science).toHaveAttribute("aria-checked", "false");
    }).pipe(Effect.provide(TestHost.layer())),
);

it.effect(
  "adds, edits, and removes filters shared with the filter button",
  () =>
    Effect.gen(function* () {
      const fields: readonly FilterField[] = [
        {
          id: "published",
          label: "Published",
          kind: "boolean",
        },
      ];
      const Example = Html.component({
        name: "SharedFiltersTest",
        model: Schema.Array(ColumnFilter),
        message: FilterEvents,
      }).make({
        init: () => [],
        update: {
          Changed: (_, { filter }) => (filter ? [filter] : []),
          Cleared: () => [],
        },
        view: (h, filters) =>
          h.div.children(
            Filter(h, {
              key: "button",
              props: { fields, filters },
              onEmit: (event) => event,
            }),
            Filter(h, {
              key: "bar",
              props: { fields, filters, variant: "bar" },
              onEmit: (event) => event,
            }),
          ),
      });
      const play = yield* HtmlPlay.make(Example, {});
      const add = HtmlLocator.role("button", { name: "Add filter" });
      const button = HtmlLocator.role("button", { name: "Filters" });
      yield* play.click(add);
      yield* play.keydown(
        HtmlLocator.role("menuitem", { name: "Published" }),
        "ArrowRight",
      );
      yield* play.click(HtmlLocator.role("menuitemradio", { name: "Yes" }));
      yield* play.expect(add).toHaveAttribute("aria-expanded", "false");
      yield* play
        .expect(button)
        .toHaveAttribute("aria-description", "Filters active");

      yield* play.click(
        HtmlLocator.role("button", { name: "Edit filter: Published — Yes" }),
      );
      yield* play.click(HtmlLocator.role("menuitemradio", { name: "No" }));
      yield* play
        .expect(HtmlLocator.role("menuitem", { name: "Clear" }))
        .toBeAbsent();
      yield* play
        .expect(
          HtmlLocator.role("button", { name: "Edit filter: Published — No" }),
        )
        .toExist();
      yield* play.click(
        HtmlLocator.role("button", { name: "Remove filter: Published" }),
      );
      yield* play.expect(button).toHaveAttribute("aria-description", false);

      yield* play.click(button);
      yield* play.keydown(
        HtmlLocator.role("menuitem", { name: "Published" }),
        "ArrowRight",
      );
      yield* play.click(HtmlLocator.role("menuitemradio", { name: "Yes" }));
      yield* play
        .expect(
          HtmlLocator.role("button", { name: "Edit filter: Published — Yes" }),
        )
        .toExist();
    }).pipe(Effect.provide(TestHost.layer())),
);
