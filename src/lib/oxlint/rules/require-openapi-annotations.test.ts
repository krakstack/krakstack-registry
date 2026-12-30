import { tester } from "../test-utils";
import { requireOpenApiAnnotations } from "./require-openapi-annotations";

const imports = `import { HttpApi, HttpApiGroup as G, HttpApiEndpoint as E, OpenApi as O } from "effect/http-api";`;
const route = `E.get("list", "/")`;
const group = `G.make("items")`;

tester.run("require-openapi-annotations", requireOpenApiAnnotations, {
  valid: [
    `${imports} HttpApi.make("Api").annotate(O.Title, "API").prefix("/api").annotate(O.Description, desc)`,
    `${imports} ${group}.annotateMerge(O.annotations({title: "Items", description}))`,
    `${imports} ${route}.annotate(O.Summary, "List").annotateMerge(O.annotations({"description": "List items."}))`,
    `${imports} ${route}.annotate(O.Exclude, true)`,
    `${imports} ${group}.add(${route}.prefix("/v1")).annotateMerge(O.annotations({exclude: true}))`,
    `${imports} const f = (E) => ${route}`,
    `import { HttpApi as H } from "other"; H.make("Api")`,
    `import * as H from "effect/http-api"; H.HttpApiEndpoint.query("q", "/").annotate(H.OpenApi.Exclude, true)`,
    `import { post as send } from "effect/http-api/HttpApiEndpoint"; import * as Docs from "effect/http-api/OpenApi"; send("x", "/").annotate(Docs.Exclude, true)`,
  ],
  invalid: [
    {
      code: `${imports} HttpApi.make("Api").annotate(O.Version, "1")`,
      errors: [/title, description/],
    },
    {
      code: `${imports} ${group}.add(${route}.annotate(O.Exclude, true))`,
      errors: [/title, description/],
    },
    {
      code: `${imports} ${group}.annotate(O.Title, "Items").annotate(O.Description, "  ")`,
      errors: [/annotations: description\./],
    },
    {
      code: `${imports} ${route}.annotateMerge(O.annotations({ summary: \` \`, description: "List items", exclude: false }))`,
      errors: [/annotations: summary\./],
    },
    {
      code: `${imports} ${route}.annotate(O.Summary, "List").annotate(O.Summary, "")`,
      errors: [/summary, description/],
    },
    {
      code: `${imports} const f = (O) => ${route}.annotate(O.Exclude, true)`,
      errors: [/summary, description/],
    },
    {
      code: `${imports} E.make("GET")("list", "/")`,
      errors: [/summary, description/],
    },
    {
      code: `import { delete as remove } from "effect/http-api/HttpApiEndpoint"; remove("item", "/")`,
      errors: [/summary, description/],
    },
  ],
});
