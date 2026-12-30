import { Schema } from "effect";

export const AutoHeightPropsSchema = Schema.Struct({
  duration: Schema.optional(Schema.Finite),
  className: Schema.optional(Schema.String),
  contentClassName: Schema.optional(Schema.String),
}).annotate({ identifier: "AutoHeightProps" });

export type AutoHeightProps = typeof AutoHeightPropsSchema.Type;
