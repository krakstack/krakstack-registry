import {
  Codegen,
  Effect,
  FileSystem,
  Path,
  Schema,
  SchemaRepresentation,
} from "effect";
import type { JsonSchema } from "effect";
import { documentedSchemaTypes } from "./documented-schema-types";
import { runtimeSchemaSource } from "./runtime-schema-source";

export class GenerationError extends Schema.TaggedError<
  GenerationError,
  { readonly brand: unique symbol }
>()("GenerationError", { message: Schema.String }) {}

interface SchemaRoot {
  name: string;
  origin: string;
  source: string;
  schema: JsonSchema.JsonSchema;
}

export const schemaCodegen = () => {
  const schemas = new Codegen.Module();
  const schemaAliases = new Map<string, string>();
  const types = documentedSchemaTypes();
  const addRuntime = (
    representations: Readonly<
      Record<string, SchemaRepresentation.Representation>
    >,
    references: SchemaRepresentation.References,
  ) => {
    for (const [name, binding] of schemas.addSchemas(representations, {
      references,
    })) {
      if (name !== binding.name) schemaAliases.set(name, binding.name);
    }
  };
  return {
    add: (
      name: string,
      document: () => JsonSchema.Document<"draft-2020-12">,
      origin: string,
      source: string,
    ) =>
      Effect.try({
        try: () => {
          const schemaName = `${name}Schema`;
          const imported = SchemaRepresentation.fromJsonSchemaDocument(
            document(),
            {
              patterns: "apply",
            },
          );
          const representation = SchemaRepresentation.toRepresentation(
            imported.annotate({ identifier: schemaName }).ast,
          );
          addRuntime(
            { [schemaName]: representation.representation },
            representation.references,
          );
          types.add(
            [
              {
                name,
                representation: representation.representation,
                summary: origin,
                source,
              },
            ],
            representation.references,
          );
        },
        catch: (cause) =>
          new GenerationError({
            message: `${origin} (${name}): ${String(cause)}`,
          }),
      }),
    addGroup: (
      [first, ...rest]: readonly [SchemaRoot, ...SchemaRoot[]],
      definitions: Readonly<Record<string, JsonSchema.JsonSchema>>,
    ) =>
      Effect.try({
        try: () => {
          const roots = [first, ...rest];
          const imported = SchemaRepresentation.fromJsonSchemaMultiDocument(
            {
              dialect: "draft-2020-12",
              schemas: [first.schema, ...rest.map(({ schema }) => schema)],
              definitions,
            },
            { patterns: "apply" },
          );
          const { representations, references } =
            SchemaRepresentation.toRepresentations([
              imported[0].annotate({ identifier: `${first.name}Schema` }).ast,
              ...imported
                .slice(1)
                .map(
                  (schema, index) =>
                    schema.annotate({ identifier: `${rest[index].name}Schema` })
                      .ast,
                ),
            ]);
          addRuntime(
            Object.fromEntries(
              roots.map(({ name }, index) => [
                `${name}Schema`,
                representations[index],
              ]),
            ),
            references,
          );
          types.add(
            roots.map(({ name, origin, source }, index) => ({
              name,
              summary: origin,
              source,
              representation: representations[index],
            })),
            references,
          );
        },
        catch: (cause) =>
          new GenerationError({
            message: `Schema group beginning with ${first.name}: ${String(cause)}`,
          }),
      }),
    types: () => types.print(),
    schemas: () => runtimeSchemaSource(schemas, schemaAliases),
  };
};

export interface GenerationOptions<E, R> {
  check: boolean;
  format: (path: string, source: string) => Effect.Effect<string, E, R>;
}

export const generatedFiles = Effect.fnUntraced(function* <E, R>(
  { check, format }: GenerationOptions<E, R>,
  command: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* path.fromFileUrl(new URL("../", import.meta.url));
  const stale: string[] = [];
  return {
    write: Effect.fnUntraced(function* (
      filename: string,
      declarations: string[],
    ) {
      const source = yield* format(filename, declarations.join("\n\n"));
      const output = path.join(root, filename);
      if (!check) {
        yield* fs.makeDirectory(path.dirname(output), { recursive: true });
        yield* fs.writeFileString(output, source);
      } else if (
        !(yield* fs.exists(output)) ||
        (yield* fs.readFileString(output)) !== source
      ) {
        stale.push(filename);
      }
    }),
    finish: () =>
      stale.length === 0
        ? Effect.void
        : Effect.fail(
            new GenerationError({
              message: `${stale.join(", ")} out of date. Run bun run ${command}.`,
            }),
          ),
  };
});
