import { Effect, JsonSchema, Schema } from "effect";

const OpenApiDocument = Schema.Struct({
  openapi: Schema.String.check(Schema.isPattern(/^3\.0\.\d+$/)),
  paths: Schema.optionalKey(Schema.JsonObject),
  components: Schema.Struct({
    schemas: Schema.Record(Schema.String, Schema.JsonObject),
  }),
}).annotate({ identifier: "OpenApi30Document" });

const SchemaObject = Schema.Struct({
  $ref: Schema.optionalKey(Schema.String),
  type: Schema.optionalKey(
    Schema.Literals([
      "object",
      "array",
      "string",
      "number",
      "integer",
      "boolean",
    ]),
  ),
  properties: Schema.optionalKey(
    Schema.Record(Schema.String, Schema.JsonObject),
  ),
  additionalProperties: Schema.optionalKey(
    Schema.Union([Schema.Boolean, Schema.JsonObject]),
  ),
  items: Schema.optionalKey(Schema.JsonObject),
  allOf: Schema.optionalKey(Schema.Array(Schema.JsonObject)),
  anyOf: Schema.optionalKey(Schema.Array(Schema.JsonObject)),
  oneOf: Schema.optionalKey(Schema.Array(Schema.JsonObject)),
}).annotate({ identifier: "OpenApi30SchemaObject" });

const keywords = new Set([
  ...Object.keys(SchemaObject.fields),
  "title",
  "description",
  "default",
  "example",
  "deprecated",
  "externalDocs",
  "xml",
  "format",
  "nullable",
  "readOnly",
  "writeOnly",
  "required",
  "enum",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "multipleOf",
  "minLength",
  "maxLength",
  "pattern",
  "minItems",
  "maxItems",
  "uniqueItems",
  "minProperties",
  "maxProperties",
]);
const isObject = Schema.is(Schema.JsonObject);
const refPath = Schema.decodeUnknownSync(
  Schema.String.check(
    Schema.isPattern(/^#\/components\/schemas\/(?:[^/~]|~[01])+$/),
  ),
);
const decodeSchemaObject = Schema.decodeUnknownSync(SchemaObject);
const pointerToken = (key: string) =>
  key.replaceAll("~", "~0").replaceAll("/", "~1");

export class OpenApiImportError extends Schema.TaggedError<
  OpenApiImportError,
  { readonly brand: unique symbol }
>()("OpenApiImportError", { message: Schema.String }) {}

export const decodeOpenApi = Schema.decodeUnknownEffect(
  Schema.fromJsonString(OpenApiDocument),
);

/** Import one schema and its reachable local component definitions. */
export const importOpenApiSchema = (
  document: typeof OpenApiDocument.Type,
  name: string,
  adapt: (
    node: Schema.JsonObject,
    location: { component: string; path: string },
  ) => Schema.JsonObject = (node) => node,
) =>
  Effect.try({
    try: () => {
      const components = document.components.schemas;
      const definitions = new Map<string, JsonSchema.JsonSchema>();
      const visiting = new Set<string>();

      const visitComponent = (component: string, from: string) => {
        if (visiting.has(component) || definitions.has(component)) return;
        if (!Object.hasOwn(components, component))
          throw new Error(
            `${from}: missing component ${JSON.stringify(component)}`,
          );
        visiting.add(component);
        const normalized = visit(components[component], component, "#");
        definitions.set(
          component,
          JsonSchema.fromSchemaOpenApi3_0(normalized).schema,
        );
        visiting.delete(component);
      };
      const visit = (
        raw: Schema.JsonObject,
        component: string,
        path: string,
      ): Schema.JsonObject => {
        const location = `${component} ${path}`;
        const node = adapt(raw, { component, path });
        let parsed: typeof SchemaObject.Type;
        try {
          parsed = decodeSchemaObject(node);
        } catch (cause) {
          throw new Error(`${location}: ${String(cause)}`);
        }
        if (parsed.$ref !== undefined) {
          // OpenAPI 3.0 Reference Objects ignore siblings. Use allOf for a
          // description or other annotations on a reference use.
          let target: string;
          try {
            target = refPath(decodeURIComponent(parsed.$ref))
              .slice("#/components/schemas/".length)
              .replaceAll("~1", "/")
              .replaceAll("~0", "~");
          } catch {
            throw new Error(
              `${location}/$ref: unsupported reference ${JSON.stringify(parsed.$ref)}`,
            );
          }
          visitComponent(target, `${location}/$ref`);
          return { $ref: parsed.$ref };
        }
        for (const key of Object.keys(node)) {
          if (!keywords.has(key) && !key.startsWith("x-"))
            throw new Error(
              `${location}/${pointerToken(key)}: unsupported OpenAPI keyword ${key}`,
            );
        }
        const converted = Object.fromEntries(Object.entries(node));
        if (parsed.properties) {
          converted.properties = Object.fromEntries(
            Object.entries(parsed.properties).map(([key, child]) => [
              key,
              visit(
                child,
                component,
                `${path}/properties/${pointerToken(key)}`,
              ),
            ]),
          );
        }
        for (const key of ["items", "additionalProperties"] as const) {
          const child = parsed[key];
          if (isObject(child))
            converted[key] = visit(child, component, `${path}/${key}`);
        }
        for (const key of ["allOf", "anyOf", "oneOf"] as const) {
          if (parsed[key]) {
            converted[key] = parsed[key].map((child, index) =>
              visit(child, component, `${path}/${key}/${index}`),
            );
          }
        }
        return converted;
      };
      visitComponent(name, name);
      const schema = definitions.get(name);
      if (!schema) throw new Error(`Missing imported component ${name}`);
      return {
        dialect: "draft-2020-12",
        schema,
        definitions: Object.fromEntries(definitions),
      } satisfies JsonSchema.Document<"draft-2020-12">;
    },
    catch: (cause) =>
      new OpenApiImportError({ message: `${name}: ${String(cause)}` }),
  });
