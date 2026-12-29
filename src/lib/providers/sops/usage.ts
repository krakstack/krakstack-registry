import * as Sops from "@/lib/providers/sops";
import * as Alchemy from "alchemy";
import { Config, Effect, Layer } from "effect";

export default Alchemy.Stack(
  "Example",
  {
    providers: Layer.empty,
    state: Alchemy.localState(),
    secrets: [
      Sops.File("secrets/shared.enc.json"),
      Sops.File(({ stage }) => `secrets/${stage}.enc.yaml`),
      Sops.Binary("secrets/client.enc.bin", "CLIENT_CERT_BASE64"),
    ],
  },
  Effect.gen(function* () {
    const apiKey = yield* Config.Redacted("API_KEY");
    // Pass apiKey to a resource that accepts redacted inputs.
    void apiKey;
  }),
);
