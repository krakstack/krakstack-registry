import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { getLocale } from "@/paraglide/runtime";
import { cn } from "@/lib/utils";
import { FilterEvents } from "../index";
import { ColumnFilter, FilterVariant } from "../schema";
import {
  initialPreviewFilters,
  filterPreviewClasses,
  filterPreviewExamples,
  previewFields,
  updatePreviewFilters,
} from "../index.preview";
import { Filter } from "./index";

const Example = Html.component({
  name: "FilterExample",
  props: Schema.Struct({
    variant: FilterVariant,
  }).annotate({
    identifier: "FilterExampleProps",
  }),
  model: Schema.Array(ColumnFilter),
  message: FilterEvents,
}).make({
  init: ({ props }) => (props.variant === "icon" ? [] : initialPreviewFilters),
  update: {
    Changed: ($, { id, filter }) => updatePreviewFilters($.model, id, filter),
    Cleared: () => [],
  },
  view: (h, filters) => {
    const locale = getLocale();
    const { variant } = h.props;
    const props = { fields: previewFields(locale), filters, locale };
    const button = Filter(h, {
      key: "menu",
      props: { ...props, variant: variant === "icon" ? "icon" : "button" },
      onEmit: (event) => event,
    });
    return variant === "bar"
      ? h.div.class(filterPreviewClasses.combined).children(
          button,
          filters.length > 0 &&
            Filter(h, {
              key: "bar",
              props: {
                ...props,
                variant: "bar",
                className: filterPreviewClasses.bar,
              },
              onEmit: (event) => event,
            }),
        )
      : button;
  },
});

export const Preview = Html.component({
  name: "FilterPreview",
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: {},
  view: (h) =>
    h.div.class("flex flex-wrap items-start gap-8").children(
      filterPreviewExamples(getLocale()).map(({ label, variant }) =>
        h.section
          .key(variant)
          .class(
            cn(
              "grid min-w-0 justify-items-start gap-2",
              variant === "bar" && "basis-full",
            ),
          )
          .children(
            h.p.class("text-muted-foreground text-sm").children(label),
            Example(h, {
              key: variant,
              props: { variant },
            }),
          ),
      ),
    ),
});
