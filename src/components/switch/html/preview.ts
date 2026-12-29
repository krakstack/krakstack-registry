import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { m } from "@/paraglide/messages";
import { switchExamples } from "../index.preview";
import { Switch } from "./.";

export const Preview = Html.component({
  name: "SwitchPreview",
  model: Schema.Boolean,
  message: Schema.Boolean,
  restore: false,
}).make({
  init: () => true,
  update: (_, checked) => checked,
  view: (h, animated) =>
    h.div.class("grid gap-4").children(
      h.label.class("flex items-center gap-2").children(
        h.input
          .attr("type", "checkbox")
          .checked(animated)
          .on("change", ({ checked }) => checked),
        m.switch_animate(),
      ),
      ...switchExamples().map(({ key, props, label }) =>
        h.label
          .class("flex items-center gap-3")
          .children(
            Switch(h, { key, props: { ...props, animated } }),
            h.span.children(label),
          ),
      ),
    ),
});
