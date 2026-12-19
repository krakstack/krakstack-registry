import * as Kubernetes from "@alchemy.run/kubernetes";
import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import * as Alchemy from "alchemy";
import * as Output from "alchemy/Output";
import { Effect, Redacted, Schema } from "effect";
import * as Builtin from "./index";

it.effect("rejects ephemeral containers in Pod manifests before apply", () =>
  Effect.gen(function* () {
    const decode = Schema.decodeUnknownEffect(Builtin.PodInputSchema, {
      onExcessProperty: "error",
    });
    const pod = {
      metadata: { name: "example" },
      spec: { containers: [{ name: "app", image: "nginx:1.28" }] },
    } satisfies Builtin.PodInput;
    expect(yield* decode(pod)).toEqual(pod);
    const error = yield* Effect.flip(
      decode({
        ...pod,
        spec: {
          ...pod.spec,
          ephemeralContainers: [{ name: "debug", image: "busybox:1.37" }],
        },
      }),
    );
    expect(error.message).toContain("ephemeralContainers");
  }),
);

it.effect("accepts role references without a server-defaulted API group", () =>
  Effect.gen(function* () {
    const roleBinding = {
      metadata: { name: "reader", namespace: "default" },
      roleRef: { kind: "Role", name: "reader" },
    } satisfies Builtin.RoleBindingInput;
    const clusterBinding = {
      metadata: { name: "reader" },
      roleRef: { kind: "ClusterRole", name: "reader" },
    } satisfies Builtin.ClusterRoleBindingInput;
    expect(
      yield* Schema.decodeUnknownEffect(Builtin.RoleBindingInputSchema)(
        roleBinding,
      ),
    ).toEqual(roleBinding);
    expect(
      yield* Schema.decodeUnknownEffect(Builtin.ClusterRoleBindingInputSchema)(
        clusterBinding,
      ),
    ).toEqual(clusterBinding);
  }),
);

it.effect(
  "validates a workload template with unnamed Pod metadata and storage quantities",
  () =>
    Effect.gen(function* () {
      const labels = { app: "web" };
      const input = {
        metadata: { name: "web", namespace: "default" },
        spec: {
          serviceName: "web",
          selector: { matchLabels: labels },
          template: {
            metadata: { labels },
            spec: { containers: [{ name: "web", image: "nginx:1.28" }] },
          },
          volumeClaimTemplates: [
            {
              metadata: { name: "data" },
              spec: {
                accessModes: ["ReadWriteOnce"],
                resources: { requests: { storage: "1Gi" } },
              },
            },
          ],
        },
      } satisfies Builtin.StatefulSetInput;
      expect(
        yield* Schema.decodeUnknownEffect(Builtin.StatefulSetInputSchema, {
          onExcessProperty: "error",
        })(input),
      ).toEqual(input);
    }),
);

it.effect("validates recursive CRD schemas and JSON defaults", () =>
  Effect.gen(function* () {
    const input = {
      metadata: { name: "widgets.example.com" },
      spec: {
        group: "example.com",
        names: { plural: "widgets", singular: "widget", kind: "Widget" },
        scope: "Namespaced",
        versions: [
          {
            name: "v1",
            served: true,
            storage: true,
            schema: {
              openAPIV3Schema: {
                type: "object",
                additionalProperties: false,
                properties: {
                  spec: {
                    type: "object",
                    default: { replicas: 1 },
                    additionalProperties: { type: "integer" },
                  },
                },
              },
            },
          },
        ],
      },
    } satisfies Builtin.CustomResourceDefinitionInput;
    const decode = Schema.decodeUnknownEffect(
      Builtin.CustomResourceDefinitionInputSchema,
      {
        onExcessProperty: "error",
      },
    );
    expect(yield* decode(input)).toEqual(input);
  }),
);

it.effect("keeps only writable metadata for the resource's scope", () =>
  Effect.gen(function* () {
    const strict = { onExcessProperty: "error" } as const;
    const namespace = Schema.decodeUnknownEffect(
      Builtin.NamespaceInputSchema,
      strict,
    );
    const configMap = Schema.decodeUnknownEffect(
      Builtin.ConfigMapInputSchema,
      strict,
    );
    const metadata = {
      name: "sample",
      labels: { "app.kubernetes.io/name": "sample" },
    };
    expect(yield* namespace({ metadata })).toEqual({ metadata });
    expect(
      (yield* Effect.flip(
        namespace({ metadata: { ...metadata, namespace: "default" } }),
      )).message,
    ).toContain("namespace");
    expect(
      (yield* Effect.flip(
        namespace({ metadata: { ...metadata, uid: "server-id" } }),
      )).message,
    ).toContain("uid");
    expect(
      (yield* Effect.flip(namespace({ metadata, status: {} }))).message,
    ).toContain("status");
    expect((yield* Effect.flip(namespace({ metadata: {} }))).message).toContain(
      "name",
    );

    const namespaced = {
      metadata: { ...metadata, namespace: "default" },
      data: { "app.json": "{}" },
    };
    expect(yield* configMap(namespaced)).toEqual(namespaced);
    expect(yield* configMap({ metadata })).toEqual({ metadata });
  }),
);

it.effect("validates numeric and named ports and preserves open maps", () =>
  Effect.gen(function* () {
    const decode = Schema.decodeUnknownEffect(Builtin.ServiceInputSchema, {
      onExcessProperty: "error",
    });
    const input = {
      metadata: { name: "sample", namespace: "default" },
      spec: {
        selector: { "app.kubernetes.io/name": "sample" },
        ports: [
          { name: "web", port: 80, targetPort: "http" },
          { name: "metrics", port: 9090, targetPort: 9090 },
        ],
      },
    } satisfies Builtin.ServiceInput;
    expect(yield* decode(input)).toEqual(input);
    for (const port of [
      { targetPort: "http" },
      { port: 80, targetPort: 1.5 },
    ]) {
      expect(
        yield* Effect.flip(decode({ ...input, spec: { ports: [port] } })),
      ).toBeDefined();
    }
    expect(
      yield* Schema.decodeUnknownEffect(Builtin.NetworkPolicyInputSchema)({
        metadata: input.metadata,
        spec: {
          podSelector: { matchLabels: input.spec.selector },
          ingress: [{ ports: [{ port: "http" }] }],
        },
      }),
    ).toMatchObject({ spec: { ingress: [{ ports: [{ port: "http" }] }] } });
  }),
);

it.effect(
  "registers Alchemy manifests under caller IDs and retains nested inputs",
  () =>
    Effect.gen(function* () {
      const cluster = Kubernetes.KubeConfig({ context: "test" });
      const stack = yield* Alchemy.Stack(
        "BuiltinTest",
        { providers: Kubernetes.providers(), state: Alchemy.inMemoryState() },
        Effect.gen(function* () {
          const namespace = yield* Builtin.Namespace("AppNamespace", {
            cluster,
            metadata: { name: "app" },
          });
          const password = Output.map(namespace.name, () =>
            Redacted.make("fixture"),
          );
          yield* Builtin.Secret("AppSecret", {
            cluster: namespace.connection,
            metadata: { name: "credentials", namespace: namespace.name },
            stringData: { password },
          });
        }),
      ).pipe(
        Effect.provideService(Alchemy.Stage, "test"),
        Effect.provideService(Alchemy.AlchemyContext, {
          dotAlchemy: "tmp",
          dev: false,
          adopt: false,
        }),
        Effect.provide(NodeServices.layer),
        Effect.scoped,
      );
      expect(stack.resources.AppNamespace.FQN).toBe("AppNamespace");
      expect(stack.resources.AppNamespace.Type).toBe("Kubernetes.Manifest");
      expect(stack.resources.AppNamespace.Props.manifest).toEqual({
        apiVersion: "v1",
        kind: "Namespace",
        metadata: { name: "app" },
      });
      expect(stack.resources.AppSecret.FQN).toBe("AppSecret");
      const secret = yield* Output.evaluate(
        stack.resources.AppSecret.Props.manifest,
        {
          AppNamespace: { name: "app" },
        },
      ).pipe(Effect.provide(Alchemy.inMemoryState()));
      expect(secret).toEqual({
        apiVersion: "v1",
        kind: "Secret",
        metadata: { name: "credentials", namespace: "app" },
        stringData: { password: Redacted.make("fixture") },
      });
    }),
);
