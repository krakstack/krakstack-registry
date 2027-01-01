import { expect, it } from "@effect/vitest";
import { Codegen, Schema, SchemaRepresentation } from "effect";
import { runtimeSchemaSource } from "./runtime-schema-source";

const generate = (name: string, schema: Schema.Top) => {
  const module = new Codegen.Module();
  const { representation, references } = SchemaRepresentation.toRepresentation(
    schema.annotate({ identifier: name }).ast,
  );
  module.addSchemas({ [name]: representation }, { references });
  return runtimeSchemaSource(module);
};

it("omits type aliases for non-recursive validators", () => {
  const output = generate(
    "LeafSchema",
    Schema.Struct({ value: Schema.String }),
  );
  expect(output).toContain(
    "export const LeafSchema = /* @__PURE__ */ (() => Schema.Struct(",
  );
  expect(output).not.toContain("type LeafSchema");
});

it("shares repeated field descriptions without changing their contents", () => {
  const description =
    'Use the "primary" database for writes.\nRead replicas may lag behind the primary.';
  const field = Schema.String.annotate({ description });
  const output = generate(
    "Config",
    Schema.Struct({ first: field, second: field }),
  );
  expect(output.split(JSON.stringify(description))).toHaveLength(2);
  expect(output.match(/"description": description0/g)).toHaveLength(2);
});

it("retains the internal type used by a recursive validator", () => {
  type Tree = { readonly children: readonly Tree[] };
  const tree: Schema.Codec<Tree> = Schema.Struct({
    children: Schema.Array(Schema.suspend(() => tree)),
  }).annotate({ identifier: "TreeSchema" });
  const output = generate("TreeSchema", tree);
  const alias = output.match(
    /Schema\.suspend\(\(\): Schema\.Codec<(\w+)>/,
  )?.[1];
  expect(alias).toBeDefined();
  expect(output).toContain(`type ${alias} =`);
  expect(output).toContain("export const TreeSchema");
  expect(output).not.toContain("export type ");
});
