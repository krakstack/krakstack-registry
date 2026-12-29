import { Schema } from "effect";
import { Component, UiSchema } from "effect/ui";
import { SwitchPropsSchema, type SwitchProps } from "./schema";

export const switchLabels = (locale = "en", labels?: SwitchProps["labels"]) =>
  labels ??
  (locale.split("-")[0]?.toLowerCase() === "fr"
    ? { on: "OUI", off: "NON" }
    : { on: "ON", off: "OFF" });

export const SwitchMessage = UiSchema.TaggedEnum({
  Toggled: { checked: Schema.Boolean },
}).annotate({ identifier: "SwitchMessage" });
const Events = UiSchema.TaggedEnum({
  CheckedChanged: { checked: Schema.Boolean },
}).annotate({ identifier: "SwitchEvents" });

export const switchOptions = {
  name: "Switch",
  props: SwitchPropsSchema,
  model: Schema.Boolean,
  message: SwitchMessage,
  events: Events,
  restore: false,
} as const;

type Message = typeof SwitchMessage.Type;
type Event = typeof Events.Type;
const update: (
  context: Component.Update<boolean, Message, Event, SwitchProps>,
  message: Message,
) => Component.Step<boolean, Message, Event> | boolean = Component.define(
  switchOptions,
).update({
  Toggled: ($, { checked }) =>
    $.set($.props.checked === undefined ? checked : $.model).emit(
      Events.CheckedChanged({ checked }),
    ),
});

export const switchBehaviours = {
  init: ({ props }: { props: SwitchProps }) => props.defaultChecked ?? false,
  update,
};
