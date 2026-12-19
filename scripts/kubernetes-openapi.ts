import { Schema } from "effect";
import type { Effect } from "effect";
import type { decodeOpenApi } from "./openapi-import";

// One preferred API version per kind. Search events.k8s.io before core/v1,
// and use preview versions only for kinds that have no stable API in v1.35.
export const apiVersions = [
  "events.k8s.io/v1",
  "v1",
  "admissionregistration.k8s.io/v1",
  "apiextensions.k8s.io/v1",
  "apiregistration.k8s.io/v1",
  "apps/v1",
  "authentication.k8s.io/v1",
  "authorization.k8s.io/v1",
  "autoscaling/v2",
  "batch/v1",
  "certificates.k8s.io/v1",
  "coordination.k8s.io/v1",
  "discovery.k8s.io/v1",
  "flowcontrol.apiserver.k8s.io/v1",
  "networking.k8s.io/v1",
  "node.k8s.io/v1",
  "policy/v1",
  "rbac.authorization.k8s.io/v1",
  "resource.k8s.io/v1",
  "scheduling.k8s.io/v1",
  "storage.k8s.io/v1",
  "admissionregistration.k8s.io/v1beta1",
  "certificates.k8s.io/v1beta1",
  "coordination.k8s.io/v1beta1",
  "storagemigration.k8s.io/v1beta1",
  "internal.apiserver.k8s.io/v1alpha1",
  "resource.k8s.io/v1alpha3",
  "scheduling.k8s.io/v1alpha1",
];

// Alchemy's Job resource handles both the one-off and scheduled forms.
const alchemyKinds = new Set(["Deployment", "Job", "CronJob"]);
const componentRef = "#/components/schemas/";
const itemPath = /^(\/namespaces\/\{namespace\})?\/[^/{}]+\/\{name\}$/;
const CollectionPath = Schema.Struct({ post: Schema.JsonObject });
const ApplyablePath = Schema.Struct({
  delete: Schema.JsonObject,
  patch: Schema.Struct({
    "x-kubernetes-group-version-kind": Schema.Struct({
      kind: Schema.NonEmptyString,
    }),
    requestBody: Schema.Struct({
      content: Schema.Struct({
        "application/apply-patch+yaml": Schema.JsonObject,
      }),
    }),
  }),
  get: Schema.Struct({
    responses: Schema.Struct({
      "200": Schema.Struct({
        content: Schema.Struct({
          "application/json": Schema.Struct({
            schema: Schema.Struct({
              $ref: Schema.String.check(
                Schema.isPattern(/^#\/components\/schemas\/[^/]+$/),
              ),
            }),
          }),
        }),
      }),
    }),
  }),
}).annotate({ identifier: "KubernetesApplyablePath" });
const isApplyablePath = Schema.is(ApplyablePath);
const isCollectionPath = Schema.is(CollectionPath);
const isObject = Schema.is(Schema.JsonObject);

export interface ApiResource {
  kind: string;
  apiVersion: string;
  component: string;
  namespaced: boolean;
}

export type KubernetesOpenApi = Effect.Success<
  ReturnType<typeof decodeOpenApi>
>;

export const resourceEndpoints = (
  { paths = {} }: KubernetesOpenApi,
  apiVersion: string,
): ApiResource[] => {
  const prefix = apiVersion === "v1" ? "/api/v1" : `/apis/${apiVersion}`;
  return Object.entries(paths).flatMap(([path, endpoint]) => {
    if (!path.startsWith(prefix)) return [];
    const match = itemPath.exec(path.slice(prefix.length));
    if (
      !match ||
      !isApplyablePath(endpoint) ||
      !isCollectionPath(paths[path.slice(0, -"/{name}".length)])
    )
      return [];
    const { kind } = endpoint.patch["x-kubernetes-group-version-kind"];
    if (alchemyKinds.has(kind)) return [];
    return [
      {
        kind,
        apiVersion,
        component: endpoint.get.responses["200"].content[
          "application/json"
        ].schema.$ref.slice(componentRef.length),
        namespaced: match[1] !== undefined,
      },
    ];
  });
};

const objectMeta = "io.k8s.apimachinery.pkg.apis.meta.v1.ObjectMeta";
const clusterMetadata = "ClusterResourceMetadata";
const namespacedMetadata = "NamespacedResourceMetadata";
const writableMetadata = new Set([
  "name",
  "namespace",
  "annotations",
  "labels",
  "finalizers",
  "ownerReferences",
]);
const isStringArray = Schema.is(Schema.Array(Schema.String));
const podSpec = "io.k8s.api.core.v1.PodSpec";
const roleRef = "io.k8s.api.rbac.v1.RoleRef";
const crdSchema =
  "io.k8s.apiextensions-apiserver.pkg.apis.apiextensions.v1.JSONSchemaProps";
const schemaRef = { $ref: `${componentRef}${crdSchema}` };
// The published OpenAPI components leave these Go union wrappers untyped.
const crdUnions = new Map<string, Schema.JsonObject>([
  [`${crdSchema}OrArray`, { type: "array", items: schemaRef }],
  [`${crdSchema}OrBool`, { type: "boolean" }],
  [`${crdSchema}OrStringArray`, { type: "array", items: { type: "string" } }],
]);

export const withResourceMetadata = (
  document: KubernetesOpenApi,
): KubernetesOpenApi => {
  const schemas = document.components.schemas;
  const metadata = schemas[objectMeta];
  if (!metadata) return document;
  return {
    ...document,
    components: {
      schemas: {
        ...schemas,
        [clusterMetadata]: metadata,
        [namespacedMetadata]: metadata,
      },
    },
  };
};

export const kubernetesInput =
  (resource: ApiResource) =>
  (
    node: Schema.JsonObject,
    { component, path }: { component: string; path: string },
  ): Schema.JsonObject => {
    // JSONSchemaProps.default is a real CRD field inside `properties`. Drop
    // schema default annotations only; constructors send the caller's values.
    const { default: _, ...input } = node;
    if (
      node.format === "int-or-string" ||
      node["x-kubernetes-int-or-string"] === true
    ) {
      return {
        description: node.description ?? "A string or an int32.",
        oneOf: [
          { type: "integer", minimum: -2147483648, maximum: 2147483647 },
          { type: "string" },
        ],
      };
    }
    if (path === "#") {
      const alternate = crdUnions.get(component);
      if (alternate) return { ...input, oneOf: [schemaRef, alternate] };
    }
    if (node.type !== "object") return input;
    const open =
      node["x-kubernetes-preserve-unknown-fields"] === true ||
      component === "io.k8s.apimachinery.pkg.runtime.RawExtension";
    if (!isObject(node.properties)) {
      return open
        ? { ...input, additionalProperties: node.additionalProperties ?? true }
        : input;
    }
    const isRoot = component === resource.component && path === "#";
    const topLevelMetadata =
      component === clusterMetadata || component === namespacedMetadata;
    const isMetadata =
      path === "#" && (topLevelMetadata || component === objectMeta);
    const isResource =
      path === "#" && Object.hasOwn(node.properties, "metadata");
    const properties = Object.fromEntries(
      Object.entries(node.properties).filter(([key, field]) => {
        if (isObject(field) && field.readOnly === true) return false;
        if (isRoot && (key === "apiVersion" || key === "kind")) return false;
        if (isResource && key === "status") return false;
        // Ephemeral containers can only be set through the Pod subresource.
        if (
          component === podSpec &&
          path === "#" &&
          key === "ephemeralContainers"
        )
          return false;
        if (isMetadata)
          return (
            writableMetadata.has(key) &&
            (key !== "namespace" || component === namespacedMetadata)
          );
        return true;
      }),
    );
    const required = isStringArray(node.required)
      ? node.required.filter(
          (key) =>
            Object.hasOwn(properties, key) &&
            // Kubernetes defaults this on both RoleBinding and ClusterRoleBinding.
            !(component === roleRef && path === "#" && key === "apiGroup"),
        )
      : [];
    if (isRoot) {
      const field = properties.metadata;
      if (!isObject(field))
        throw new Error(`${component}: resource has no metadata schema`);
      properties.metadata = {
        ...(field.description === undefined
          ? {}
          : { description: field.description }),
        allOf: [
          {
            $ref: `${componentRef}${resource.namespaced ? namespacedMetadata : clusterMetadata}`,
          },
        ],
      };
      if (!required.includes("metadata")) required.push("metadata");
    }
    if (isMetadata && topLevelMetadata && !required.includes("name"))
      required.push("name");
    return {
      ...input,
      properties,
      required,
      additionalProperties: node.additionalProperties ?? open,
    };
  };
