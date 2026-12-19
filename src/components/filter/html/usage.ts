import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Filter } from "@krak-stack/registry/filter/html";
import { ColumnFilter } from "@krak-stack/registry/filter/schema";

const Message = UiSchema.TaggedEnum({
  Changed: { id: Schema.String, filter: Schema.NullOr(ColumnFilter) },
  Cleared: {},
});

export const ListFilters = Html.component({
  name: "ListFilters",
  props: Schema.Struct({ titleLabel: Schema.String }),
  model: Schema.Array(ColumnFilter),
  message: Message,
}).make({
  init: () => [],
  update: {
    Changed: ($, { id, filter }) => [
      ...$.model.filter((item) => item.id !== id),
      ...(filter ? [filter] : []),
    ],
    Cleared: () => [],
  },
  view: (h, filters) => {
    const props = {
      fields: [
        { id: "title", label: h.props.titleLabel, kind: "text" as const },
      ],
      filters,
    };
    return h.div
      .class("flex flex-wrap items-center gap-2")
      .children(
        Filter(h, {
          key: "button",
          props: { ...props, variant: "button" },
          onEmit: (event) => event,
        }),
        Filter(h, {
          key: "bar",
          props: { ...props, variant: "bar" },
          onEmit: (event) => event,
        }),
      );
  },
});
