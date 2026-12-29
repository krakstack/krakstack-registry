import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Switch } from "@krak-stack/registry/switch/html";

export const EmailAlerts = Html.component({
  name: "EmailAlerts",
  model: Schema.Boolean,
  message: Schema.Boolean,
}).make({
  init: () => false,
  update: (_, checked) => checked,
  view: (h, checked) =>
    h.label.children(
      "Email alerts",
      Switch(h, {
        props: {
          checked,
          name: "emailAlerts",
          variant: "rounded",
          showText: false,
        },
        onEmit: ({ checked }) => checked,
      }),
    ),
});
