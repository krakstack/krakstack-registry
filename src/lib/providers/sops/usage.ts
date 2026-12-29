import * as Sops from "@/lib/providers/sops";
import * as Alchemy from "alchemy";
import { Config, Effect, Layer } from "effect";

export default Alchemy.Stack(
  "Example",
  {
    providers: Layer.empty,
    state: Alchemy.localState(),
    secrets: [Sops.DotEnv(({ stage }) => `secrets/${stage}.enc.env`)],
  },
  Effect.gen(function* () {
    const apiKey = yield* Config.Redacted("API_KEY");
    // Pass apiKey to a resource that accepts redacted inputs.
    void apiKey;
  }),
);
