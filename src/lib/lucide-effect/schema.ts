import {
  Effect,
  Predicate,
  Schema,
  SchemaIssue,
  SchemaTransformation,
} from "effect";
import { Component, type View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { createLucideIcon } from "@/lib/lucide-effect";

export const IconNode = Schema.mutable(
  Schema.Array(
    Schema.mutable(
      Schema.Tuple([
        Schema.String,
        Schema.Record(
          Schema.String,
          Schema.UndefinedOr(Schema.Union([Schema.String, Schema.Finite])),
        ),
      ]),
    ),
  ),
);

export type Renderer = <Msg>(
  h: Html.H<Msg>,
  options: { key: string; size: number; className?: string },
) => View.Input<Msg>;

// Distinguish renderers from raw nodes in props that accept either representation.
export const IconRenderer = Schema.declare(
  (value): value is Renderer => Predicate.isFunction(value),
  {
    identifier: "IconRenderer",
    toCodecJson: () =>
      Schema.link<Renderer>()(
        Schema.Union([
          Schema.Struct({ iconNode: IconNode }),
          Schema.Struct({ component: Schema.String }),
        ]),
        SchemaTransformation.transformEffect({
          decode: (value) =>
            "iconNode" in value
              ? Effect.succeed<Renderer>(createLucideIcon(value.iconNode))
              : Effect.fail(
                  new SchemaIssue.InvalidValue({
                    message: `Cannot reconstruct ${value.component} from its name`,
                  }),
                ),
          // The inspector can describe arbitrary components without serializing code.
          encode: (render) =>
            Effect.succeed(
              Predicate.hasProperty(render, "iconNode") &&
                Schema.is(IconNode)(render.iconNode)
                ? { iconNode: render.iconNode }
                : {
                    component: Component.isComponent(render)
                      ? render.definition.name
                      : render.name || "anonymous",
                  },
            ),
        }),
      ),
  },
);
