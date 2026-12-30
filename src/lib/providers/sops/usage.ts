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
  // Validate the secret is available before configuring resources.
  Config.Redacted("API_KEY").pipe(Effect.asVoid),
);
