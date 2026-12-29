import { Schema } from "effect";

export const SwitchPropsSchema = Schema.Struct({
  variant: Schema.optional(Schema.Literals(["rectangular", "rounded"])),
  showText: Schema.optional(Schema.Boolean),
  animated: Schema.optional(Schema.Boolean),
  locale: Schema.optional(Schema.String),
  labels: Schema.optional(
    Schema.Struct({
      on: Schema.String,
      off: Schema.String,
    }).annotate({ identifier: "SwitchLabels" }),
  ),
  className: Schema.optional(Schema.String),
  classes: Schema.optional(
    Schema.Struct({
      root: Schema.optionalKey(Schema.String),
      thumb: Schema.optionalKey(Schema.String),
      text: Schema.optionalKey(Schema.String),
    }).annotate({ identifier: "SwitchClasses" }),
  ),
  id: Schema.optional(Schema.String),
  "aria-label": Schema.optional(Schema.String),
  "aria-labelledby": Schema.optional(Schema.String),
  "aria-describedby": Schema.optional(Schema.String),
  checked: Schema.optional(Schema.Boolean),
  defaultChecked: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
  readOnly: Schema.optional(Schema.Boolean),
  required: Schema.optional(Schema.Boolean),
  name: Schema.optional(Schema.String),
  value: Schema.optional(Schema.String),
  uncheckedValue: Schema.optional(Schema.String),
}).annotate({ identifier: "SwitchProps" });

export type SwitchProps = typeof SwitchPropsSchema.Type;
