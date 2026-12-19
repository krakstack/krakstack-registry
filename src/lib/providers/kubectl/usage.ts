import * as Kubectl from "@krak-stack/registry/providers/kubectl";
import * as Alchemy from "alchemy";
import { Effect } from "effect";

export default Alchemy.Stack(
  "WebTunnel",
  { providers: Kubectl.providers(), state: Alchemy.localState() },
  Effect.gen(function* () {
    const forward = yield* Kubectl.PortForward("WebForward", {
      target: "service/web",
      port: 8080,
      remotePort: "http",
      flags: { namespace: "default", "pod-running-timeout": "30s" },
    });
    return { url: forward.url };
  }),
);
