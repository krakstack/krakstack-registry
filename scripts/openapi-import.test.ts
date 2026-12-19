import { expect, it } from "@effect/vitest";
import { Effect, Schema, SchemaRepresentation } from "effect";
import { decodeOpenApi, importOpenApiSchema } from "./openapi-import";
import { schemaCodegen } from "./schema-codegen";

const decode = (schemas: Schema.JsonObject) =>
  decodeOpenApi(JSON.stringify({ openapi: "3.0.3", components: { schemas } }));

it.effect(
  "resolves reachable refs, including cycles, and keeps field descriptions",
  () =>
    Effect.gen(function* () {
      const document = yield* decode({
        Tree: {
          type: "object",
          additionalProperties: false,
          required: ["value"],
          properties: {
            value: {
              description: "Text stored at this node.",
              allOf: [{ $ref: "#/components/schemas/Text" }],
            },
            children: {
              type: "array",
              items: { $ref: "#/components/schemas/Tree" },
            },
          },
        },
        Text: { type: "string", minLength: 1, description: "Nonempty text." },
        Unused: { $ref: "https://example.com/schemas.json" },
      });
      const imported = yield* importOpenApiSchema(document, "Tree");
      expect(Object.keys(imported.definitions).sort()).toEqual([
        "Text",
        "Tree",
      ]);
      const tree = SchemaRepresentation.fromJsonSchemaDocument(imported);
      const input = { value: "root", children: [{ value: "leaf" }] };
      const accepts = Schema.is(tree);
      expect(accepts(input)).toBe(true);
      expect(accepts({ ...input, children: [{ value: "" }] })).toBe(false);

      const emission = schemaCodegen();
      yield* emission.add(
        "Tree",
        () => imported,
        "Tree input.",
        "https://example.com/openapi.json",
      );
      expect(emission.types()).toContain("Text stored at this node.");
      expect(emission.types()).toMatch(/export type \{ \w+ as Tree \}/);
      expect(emission.schemas()).toMatch(/export const TreeSchema\b/);
      expect(emission.schemas()).toContain("Nonempty text.");
    }),
);

it.effect(
  "keeps the runtime export when a private reference has the same TypeScript name",
  () =>
    Effect.gen(function* () {
      const document = yield* decode({
        treeSchema: {
          type: "object",
          properties: {
            children: {
              type: "array",
              items: { $ref: "#/components/schemas/treeSchema" },
            },
          },
        },
      });
      const imported = yield* importOpenApiSchema(document, "treeSchema");
      const emission = schemaCodegen();
      yield* emission.add(
        "Tree",
        () => imported,
        "Tree input.",
        "https://example.com/openapi.json",
      );
      expect(emission.schemas()).toMatch(
        /export \{ TreeSchema\d+ as TreeSchema \}/,
      );
      expect(emission.schemas()).not.toMatch(/export const TreeSchema\b/);
    }),
);

it.effect("reports both the selected schema and the offending field path", () =>
  Effect.gen(function* () {
    const document = yield* decode({
      Selected: { $ref: "#/components/schemas/Referenced" },
      Referenced: {
        type: "object",
        properties: { value: { not: { type: "string" } } },
      },
      Broken: {
        type: "array",
        items: { $ref: "#/components/schemas/Missing" },
      },
      External: { $ref: "models.json#/components/schemas/External" },
    });
    const unsupported = yield* Effect.flip(
      importOpenApiSchema(document, "Selected"),
    );
    expect(unsupported.message).toContain("Selected");
    expect(unsupported.message).toContain("Referenced #/properties/value/not");
    expect(unsupported.message).toContain("unsupported OpenAPI keyword");

    const missing = yield* Effect.flip(importOpenApiSchema(document, "Broken"));
    expect(missing.message).toContain("Broken #/items/$ref");
    expect(missing.message).toContain('missing component "Missing"');
    const external = yield* Effect.flip(
      importOpenApiSchema(document, "External"),
    );
    expect(external.message).toContain(
      "External #/$ref: unsupported reference",
    );
  }),
);
