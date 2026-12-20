import * as Kubernetes from "@alchemy.run/kubernetes";
import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import * as Alchemy from "alchemy";
import * as Command from "alchemy/Command";
import * as Output from "alchemy/Output";
import { inMemoryState } from "alchemy/State";
import { Effect, Layer, Redacted, Schema } from "effect";
import * as CNPG from "./index";

const cluster = Kubernetes.KubeConfig({ context: "test" });
const declare = <A>(
  program: Effect.Effect<
    A,
    never,
    | Kubernetes.Providers
    | Alchemy.AlchemyContext
    | Alchemy.Stack
    | Alchemy.Provider<Command.Exec>
    | Alchemy.Provider<Command.Dev>
  >,
) =>
  Alchemy.Stack(
    "CNPGTest",
    {
      providers: Layer.mergeAll(Kubernetes.providers(), Command.providers()),
      state: inMemoryState(),
    },
    program,
  ).pipe(
    Effect.provideService(Alchemy.Stage, "test"),
    Effect.provideService(Alchemy.AlchemyContext, {
      dotAlchemy: "tmp",
      dev: false,
      adopt: false,
    }),
    Effect.provide(NodeServices.layer),
    Effect.scoped,
    Effect.map((stack) => stack.output),
  );

it.effect(
  "provides the same redacted environment input to local and Kubernetes apps",
  () =>
    Effect.gen(function* () {
      const { localApp, deployment, inClusterDev, resources } = yield* declare(
        Effect.gen(function* () {
          const namespace = "data";
          const metadata = { name: "planner", namespace };
          const postgres = yield* CNPG.Cluster("Postgres", {
            cluster,
            metadata: { name: "postgres", namespace },
            spec: { storage: { size: "1Gi" } },
          });
          const roleSpec = {
            cluster: { name: postgres.name },
            name: "planner@role",
            login: true,
          };
          const role = yield* CNPG.DatabaseRole("Role", {
            cluster,
            metadata,
            spec: roleSpec,
          });
          const databaseSpec = {
            cluster: roleSpec.cluster,
            name: "planner/db",
            owner: Output.map(role.name, () => roleSpec.name),
          };
          const database = yield* CNPG.Database("Database", {
            cluster,
            metadata,
            spec: databaseSpec,
          });
          const props = {
            role: { resource: role, spec: roleSpec },
            database: { resource: database, spec: databaseSpec },
            password: Redacted.make("p@ss:/?#"),
          };
          const dev = Effect.updateService(
            Alchemy.AlchemyContext,
            (context) => ({
              ...context,
              dev: true,
            }),
          );
          const local = yield* CNPG.ConnectPostgres("Local", props).pipe(dev);
          const deployed = yield* CNPG.ConnectPostgres("Deployed", props);
          const inClusterDev = yield* CNPG.ConnectPostgres("InClusterDev", {
            ...props,
            mode: "in-cluster",
          }).pipe(dev);
          const localApp = yield* Command.Dev("LocalApp", {
            command: "fixture",
            env: { DATABASE_URL: local.connectionString },
          });
          const deployment = yield* Kubernetes.Deployment("App", {
            cluster,
            namespace: "app",
            image: "planner:test",
            env: { DATABASE_URL: deployed.connectionString },
          });
          const { resources } = yield* Alchemy.Stack;
          return { localApp, deployment, inClusterDev, resources };
        }),
      );

      const upstream = {
        Role: { name: "planner-role" },
        Postgres: { name: "postgres" },
        Database: {
          name: "planner-db-object",
          namespace: "data",
          connection: Kubernetes.KubeConfig({
            context: "kind-test",
            path: "/tmp/isolated-kubeconfig",
          }),
        },
        LocalClusterReady: { hash: { input: "cluster-ready" } },
        LocalDatabaseReady: { hash: { input: "database-ready" } },
        LocalPortForward: { url: "http://localhost:55432" },
      };
      const evaluate = <A>(input: A | Output.Output<A, never>) =>
        Output.evaluate(input, upstream).pipe(Effect.provide(inMemoryState()));
      const evaluateDatabaseUrl = (input: unknown) =>
        evaluate(input).pipe(
          Effect.flatMap(
            Schema.decodeUnknownEffect(Schema.Redacted(Schema.String)),
          ),
        );
      const wait = yield* evaluate<string>(
        resources.LocalDatabaseReady.Props.command,
      );
      expect(wait).toContain("jsonpath={.status.applied}=true");
      expect(wait).toContain("databaseroles.postgresql.cnpg.io/planner-role");
      expect(wait).toContain("databases.postgresql.cnpg.io/planner-db-object");
      const tunnel = yield* evaluate<string>(
        resources.LocalPortForward.Props.command,
      );
      expect(tunnel).toContain("--address=127.0.0.1");
      expect(tunnel).toContain("--context=kind-test");
      expect(tunnel).toContain("--kubeconfig=/tmp/isolated-kubeconfig");
      expect(tunnel).toContain("service/postgres-rw 55432:5432");
      const localUrl = yield* evaluateDatabaseUrl(
        localApp.Props.env?.DATABASE_URL,
      );
      expect(Redacted.value(localUrl)).toBe(
        "postgresql://planner%40role:p%40ss%3A%2F%3F%23@127.0.0.1:55432/planner%2Fdb",
      );

      const clusterUrl = yield* evaluateDatabaseUrl(
        deployment.Props.env?.DATABASE_URL,
      );
      expect(Redacted.value(clusterUrl)).toBe(
        "postgresql://planner%40role:p%40ss%3A%2F%3F%23@postgres-rw.data.svc.cluster.local:5432/planner%2Fdb",
      );
      const inClusterDevUrl = yield* evaluate(inClusterDev.connectionString);
      expect(Redacted.value(inClusterDevUrl)).toBe(Redacted.value(clusterUrl));
      expect(Object.keys(resources)).not.toContain("InClusterDevPortForward");
    }),
);

it.effect("validates concrete chart values without dropping open fields", () =>
  Effect.gen(function* () {
    const values = {
      replicaCount: 2,
      logLevel: "info",
      extra: { enabled: true },
    };
    expect(
      yield* Schema.decodeUnknownEffect(CNPG.BarmanPluginValuesSchema)(values),
    ).toEqual(values);
    const accepts = Schema.is(CNPG.BarmanPluginValuesSchema);
    expect(accepts({ replicaCount: 1.5 })).toBe(false);
    expect(accepts({ logLevel: "verbose" })).toBe(false);
  }),
);

it.effect(
  "validates CRD constraints and exposes a read-only status schema",
  () =>
    Effect.gen(function* () {
      const spec = {
        configuration: { destinationPath: "s3://backup/", data: { jobs: 1 } },
        retentionPolicy: "30d",
      };
      expect(
        yield* Schema.decodeUnknownEffect(CNPG.ObjectStoreSpecSchema)(spec),
      ).toEqual(spec);
      const accepts = Schema.is(CNPG.ObjectStoreSpecSchema);
      expect(accepts({})).toBe(false);
      expect(accepts({ ...spec, retentionPolicy: "0d" })).toBe(false);
      expect(
        accepts({
          configuration: { ...spec.configuration, data: { jobs: 0 } },
        }),
      ).toBe(false);
      expect(accepts({ configuration: { destinationPath: "" } })).toBe(false);
      const status = { primary: "postgres-1", standbyNumber: 1 };
      expect(
        yield* Schema.decodeUnknownEffect(CNPG.FailoverQuorumStatusSchema)(
          status,
        ),
      ).toEqual(status);
    }),
);

it.effect("validates writable specs before Kubernetes applies defaults", () =>
  Effect.gen(function* () {
    const decode = Schema.decodeUnknownEffect(CNPG.ClusterSpecSchema, {
      onExcessProperty: "error",
    });
    const spec = { storage: { size: "20Gi" } } satisfies CNPG.ClusterSpec;
    expect(yield* decode(spec)).toEqual(spec);
    expect(Schema.is(CNPG.ClusterSpecSchema)({ ...spec, instances: 0 })).toBe(
      false,
    );
  }),
);

it.effect("strict CRD decoding reports a misspelled nested field", () =>
  Effect.gen(function* () {
    const error = yield* Effect.flip(
      Schema.decodeUnknownEffect(CNPG.ObjectStoreSpecSchema, {
        onExcessProperty: "error",
      })({
        configuration: {
          destinationPath: "s3://backup/",
          s3Credential: { region: { name: "s3", key: "AWS_DEFAULT_REGION" } },
        },
      }),
    );
    expect(error.message).toContain("s3Credential");
  }),
);

it.effect("covers companion charts and cluster-scoped resources", () =>
  Effect.gen(function* () {
    const { charts, catalog } = yield* declare(
      Effect.gen(function* () {
        const charts = [
          yield* CNPG.ClusterChart("ClusterChart", { cluster }),
          yield* CNPG.Sandbox("Sandbox", { cluster }),
          yield* CNPG.Pgbench("Pgbench", { cluster }),
        ];
        const catalog = yield* CNPG.ClusterImageCatalog("Images", {
          cluster,
          metadata: { name: "postgres-images" },
          spec: {
            images: [
              { major: 18, image: "ghcr.io/cloudnative-pg/postgresql:18" },
            ],
          },
        });
        return { charts, catalog };
      }),
    );
    expect(charts.map(({ Props }) => [Props.chart, Props.version])).toEqual([
      ["cluster", "0.9.0"],
      ["cnpg-sandbox", "0.6.1"],
      ["pgbench", "0.1.0"],
    ]);
    expect(catalog.Props.manifest).toMatchObject({
      apiVersion: "postgresql.cnpg.io/v1",
      kind: "ClusterImageCatalog",
      metadata: { name: "postgres-images" },
      spec: { images: [{ major: 18 }] },
    });
    expect(catalog.Props.manifest.metadata).not.toHaveProperty("namespace");
  }),
);

it.effect(
  "pins both generated chart versions without injecting install options",
  () =>
    Effect.gen(function* () {
      const charts = yield* declare(
        Effect.gen(function* () {
          const operator = yield* CNPG.Operator("Operator", {
            cluster,
            namespace: "cnpg-system",
            includeCrds: false,
            values: { crds: { create: false } },
          });
          const plugin = yield* CNPG.BarmanPlugin("Plugin", {
            cluster: operator.connection,
          });
          return { operator, plugin };
        }),
      );
      expect(charts.operator.Type).toBe("Kubernetes.HelmChart");
      expect(charts.operator.FQN).toBe("Operator");
      expect(charts.operator.Props).toEqual({
        cluster,
        namespace: "cnpg-system",
        includeCrds: false,
        values: { crds: { create: false } },
        chart: "cloudnative-pg",
        repo: "https://cloudnative-pg.github.io/charts",
        version: CNPG.OperatorVersion,
      });
      const pluginProps = yield* Output.evaluate(charts.plugin.Props, {
        Operator: { connection: cluster },
      }).pipe(Effect.provide(inMemoryState()));
      expect(pluginProps).toEqual({
        cluster,
        chart: "plugin-barman-cloud",
        repo: "https://cloudnative-pg.github.io/charts",
        version: CNPG.BarmanPluginVersion,
      });
    }),
);

it.effect(
  "uses CRD metadata and resolves an output inside the nested spec",
  () =>
    Effect.gen(function* () {
      const store = yield* declare(
        Effect.gen(function* () {
          const bucket = yield* Kubernetes.Manifest("Files", {
            cluster,
            manifest: {
              apiVersion: "v1",
              kind: "ConfigMap",
              metadata: { name: "test" },
            },
          });
          return yield* CNPG.ObjectStore("Store", {
            cluster,
            metadata: { name: "backup", namespace: "postgres-system" },
            spec: {
              retentionPolicy: "30d",
              configuration: {
                destinationPath: Output.interpolate`s3://${bucket.name}/postgres/`,
                s3Credentials: {
                  region: { name: "s3", key: "AWS_DEFAULT_REGION" },
                },
              },
            },
          });
        }),
      );
      expect(store.Type).toBe("Kubernetes.Manifest");
      expect(store.FQN).toBe("Store");
      const manifest = yield* Output.evaluate(store.Props.manifest, {
        Files: { name: "generated-bucket" },
      }).pipe(Effect.provide(inMemoryState()));
      expect(manifest).toEqual({
        apiVersion: "barmancloud.cnpg.io/v1",
        kind: "ObjectStore",
        metadata: { name: "backup", namespace: "postgres-system" },
        spec: {
          retentionPolicy: "30d",
          configuration: {
            destinationPath: "s3://generated-bucket/postgres/",
            s3Credentials: {
              region: { name: "s3", key: "AWS_DEFAULT_REGION" },
            },
          },
        },
      });
    }),
);
