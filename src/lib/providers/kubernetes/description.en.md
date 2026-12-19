# Kubernetes

Use `@krak-stack/registry/providers/kubernetes` to declare built-in Kubernetes
resources in an Alchemy stack. The constructors, input types, and Effect schemas
are generated from Kubernetes v1.35.0 OpenAPI.

The example connects to your current kubeconfig context. It creates a namespace
and declares a Service that targets the `http` port on Pods labeled `app: web`.
Deploy those Pods separately.

<!-- service-setup -->

## Supported resources

The SDK provides 62 constructors, including `Pod`, `StatefulSet`, `DaemonSet`,
`Ingress`, `PersistentVolumeClaim`, `Role`, and `CustomResourceDefinition`.
See the [generated resource list](https://github.com/krakcons/krakstack/blob/main/src/lib/providers/kubernetes/reference.generated.md)
for the API version and scope of every constructor.

Use Alchemy’s existing `Deployment` and `Job` resources for Deployments, Jobs,
and CronJobs. The SDK selects one API version per kind, preferring stable
versions. Preview APIs depend on your cluster’s enabled features. Use
`Kubernetes.Manifest` to apply instances of custom resources installed on your
cluster, or to choose a different API version.

Set `metadata.name` on every resource. Set `metadata.namespace` only on
namespaced resources. Constructors supply `apiVersion` and `kind` and accept
Alchemy outputs for nested values, such as `namespace.name` in the example.

## Validate concrete inputs

Each resource exports an input type and a corresponding schema, such as
`ServiceInput` and `ServiceInputSchema`. Use the schema with
`Schema.decodeUnknownEffect` to validate concrete fields before passing them to a
constructor. Pass `{ onExcessProperty: "error" }` to reject extra fields such as
`status`. The schemas work with resolved values; Kubernetes still validates the
manifest on apply.

## Switch from `Kubernetes.Manifest`

Keep the existing Alchemy resource ID, cluster, metadata, and desired fields.
Move the writable fields out of `manifest` into the constructor's props.
The constructor calls the same `Kubernetes.Manifest` resource. Run
`alchemy plan --detailed` for the same stage to verify the migration before
applying it.
