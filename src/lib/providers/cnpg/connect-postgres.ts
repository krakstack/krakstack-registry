import type { Connection } from "@alchemy.run/kubernetes";
import { AlchemyContext } from "alchemy/AlchemyContext";
import * as Output from "alchemy/Output";
import { Effect, Redacted, Schema } from "effect";
import { kubectlExec, kubectlPortForward } from "../kubectl/command";
import type { DatabaseRoleSpec, DatabaseSpec } from "./types.generated";

type ConnectionInput<A> = A | Output.Output<A, never>;

interface ConnectPostgresDatabase {
  database: {
    /** Kubernetes identity of the Database resource. */
    resource: {
      name: ConnectionInput<string>;
      namespace: ConnectionInput<string | undefined>;
      connection?: ConnectionInput<Connection>;
    };
    spec: {
      name: ConnectionInput<DatabaseSpec["name"]>;
      cluster: {
        name: ConnectionInput<NonNullable<DatabaseSpec["cluster"]["name"]>>;
      };
    };
  };
  /** Login role for the database, in the same namespace. */
  role: {
    resource: { name: ConnectionInput<string> };
    spec: { name: ConnectionInput<DatabaseRoleSpec["name"]> };
  };
  /** The same password supplied to the DatabaseRole's password Secret. */
  password: ConnectionInput<Redacted.Redacted<string>>;
}

export interface ConnectPostgresProps extends ConnectPostgresDatabase {
  /** Defaults to local under `alchemy dev` and in-cluster otherwise. */
  mode?: "local" | "in-cluster";
  /** Override the database resource's kubeconfig context for the local tunnel. */
  context?: ConnectionInput<string>;
  kubeconfig?: ConnectionInput<string>;
  /** Local port for the tunnel; defaults to 55432. */
  port?: ConnectionInput<number>;
  /** Kubernetes DNS domain; defaults to cluster.local. */
  clusterDomain?: string;
}

const asOutput = <A>(value: ConnectionInput<A>) =>
  Output.isOutput(value) ? value : Output.literal(value);

const readNamespace = Schema.decodeUnknownSync(
  Schema.NonEmptyString.annotate({ identifier: "CNPGDatabaseNamespace" }),
);

/**
 * Get a redacted connection string for a CNPG database. Pass it as
 * `env.DATABASE_URL` on `Command.Dev` or `Kubernetes.Deployment`; the
 * Deployment stores the value in its own Secret.
 */
export const ConnectPostgres = (id: string, props: ConnectPostgresProps) =>
  Effect.gen(function* () {
    const { dev } = yield* AlchemyContext;
    const { database, role } = props;
    const mode = props.mode ?? (dev ? "local" : "in-cluster");
    const clusterName = database.spec.cluster.name;
    const namespace = Output.map(
      asOutput(database.resource.namespace),
      readNamespace,
    );
    const service = Output.interpolate`${clusterName}-rw`;
    const connectionString = (address: Output.Output<string, never>) =>
      Output.map(
        Output.all(
          address,
          asOutput(role.spec.name),
          asOutput(database.spec.name),
          asOutput(props.password),
        ),
        ([host, username, databaseName, password]) =>
          Redacted.make(
            `postgresql://${encodeURIComponent(username)}:${encodeURIComponent(Redacted.value(password))}@${host}/${encodeURIComponent(databaseName)}`,
          ),
      );

    if (mode === "local") {
      const port = props.port ?? 55432;
      const kubeconfig = Output.map(
        asOutput(database.resource.connection),
        (connection) => {
          if (connection?.auth.kind !== "kubeconfig") {
            throw new Error(
              "ConnectPostgres needs a kubeconfig connection or an explicit context for the local tunnel.",
            );
          }
          return connection.auth;
        },
      );
      const flags = {
        context:
          props.context ??
          Output.map(kubeconfig, ({ context }) => context ?? ""),
        kubeconfig:
          props.kubeconfig ??
          (props.context === undefined
            ? Output.map(kubeconfig, ({ path }) => path ?? "")
            : undefined),
        namespace,
      };
      const waitFlags = [
        "context",
        "kubeconfig",
        "namespace",
        "for",
        "timeout",
      ];
      const clusterReady = yield* kubectlExec(
        `${id}ClusterReady`,
        ["wait"],
        waitFlags,
        {
          args: [
            Output.interpolate`clusters.postgresql.cnpg.io/${clusterName}`,
          ],
          after: asOutput(database.resource.name),
          flags: { ...flags, for: "condition=Ready", timeout: "300s" },
          timeout: "6 minutes",
          memo: false,
        },
      );
      const databaseReady = yield* kubectlExec(
        `${id}DatabaseReady`,
        ["wait"],
        waitFlags,
        {
          args: [
            Output.interpolate`databaseroles.postgresql.cnpg.io/${role.resource.name}`,
            Output.interpolate`databases.postgresql.cnpg.io/${database.resource.name}`,
          ],
          after: clusterReady.hash,
          flags: {
            ...flags,
            for: "jsonpath={.status.applied}=true",
            timeout: "120s",
          },
          timeout: "3 minutes",
          memo: false,
        },
      );
      const forward = yield* kubectlPortForward(
        `${id}PortForward`,
        ["port-forward"],
        ["context", "kubeconfig", "namespace", "pod-running-timeout"],
        {
          target: Output.interpolate`service/${service}`,
          port,
          remotePort: 5432,
          after: databaseReady.hash,
          flags: { ...flags, "pod-running-timeout": "30s" },
        },
      );
      const address = Output.map(
        Output.all(forward.url, asOutput(port)),
        ([, port]) => `127.0.0.1:${port}`,
      );
      return { connectionString: connectionString(address) };
    }

    const serviceAddress = Output.interpolate`${service}.${namespace}.svc.${props.clusterDomain ?? "cluster.local"}:5432`;
    const address = Output.map(
      Output.all(
        asOutput(database.resource.name),
        asOutput(role.resource.name),
        serviceAddress,
      ),
      ([, , host]) => host,
    );
    return { connectionString: connectionString(address) };
  });
