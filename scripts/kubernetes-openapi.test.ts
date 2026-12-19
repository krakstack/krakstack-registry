import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { resourceEndpoints } from "./kubernetes-openapi";
import { decodeOpenApi } from "./openapi-import";

it.effect("selects top-level resources with the full apply lifecycle", () =>
  Effect.gen(function* () {
    const item = (kind: string) => ({
      delete: {},
      patch: {
        "x-kubernetes-group-version-kind": { kind },
        requestBody: { content: { "application/apply-patch+yaml": {} } },
      },
      get: {
        responses: {
          "200": {
            content: {
              "application/json": {
                schema: { $ref: `#/components/schemas/${kind}` },
              },
            },
          },
        },
      },
    });
    const document = yield* decodeOpenApi(
      JSON.stringify({
        openapi: "3.0.0",
        components: { schemas: {} },
        paths: {
          "/api/v1/namespaces": { post: {} },
          "/api/v1/namespaces/{name}": item("Namespace"),
          "/api/v1/namespaces/{namespace}/pods": { post: {} },
          "/api/v1/namespaces/{namespace}/pods/{name}": item("Pod"),
          "/api/v1/namespaces/{namespace}/pods/{name}/status": item("Pod"),
          "/api/v1/namespaces/{namespace}/pods/{name}/eviction": { post: {} },
          "/api/v1/componentstatuses/{name}": { get: {} },
          "/apis/apps/v1/namespaces/{namespace}/deployments": { post: {} },
          "/apis/apps/v1/namespaces/{namespace}/deployments/{name}":
            item("Deployment"),
          "/apis/batch/v1/namespaces/{namespace}/jobs": { post: {} },
          "/apis/batch/v1/namespaces/{namespace}/jobs/{name}": item("Job"),
          "/apis/batch/v1/namespaces/{namespace}/cronjobs": { post: {} },
          "/apis/batch/v1/namespaces/{namespace}/cronjobs/{name}":
            item("CronJob"),
        },
      }),
    );
    expect(resourceEndpoints(document, "v1")).toEqual([
      {
        kind: "Namespace",
        apiVersion: "v1",
        component: "Namespace",
        namespaced: false,
      },
      { kind: "Pod", apiVersion: "v1", component: "Pod", namespaced: true },
    ]);
    expect(resourceEndpoints(document, "apps/v1")).toEqual([]);
    expect(resourceEndpoints(document, "batch/v1")).toEqual([]);
  }),
);
