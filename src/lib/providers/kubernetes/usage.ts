import * as Kubernetes from "@alchemy.run/kubernetes";
import * as K8S from "@krak-stack/registry/providers/kubernetes";
import * as Alchemy from "alchemy";
import { Effect } from "effect";

export default Alchemy.Stack(
  "Web",
  { providers: Kubernetes.providers(), state: Alchemy.localState() },
  Effect.gen(function* () {
    const cluster = Kubernetes.KubeConfig();
    const namespace = yield* K8S.Namespace("AppNamespace", {
      cluster,
      metadata: { name: "web" },
    });

    return yield* K8S.Service("WebService", {
      cluster: namespace.connection,
      metadata: { name: "web", namespace: namespace.name },
      spec: {
        selector: { app: "web" },
        ports: [{ name: "web", port: 80, targetPort: "http" }],
      },
    });
  }),
);
