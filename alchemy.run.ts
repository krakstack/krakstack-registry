import * as Alchemy from "alchemy";
import * as Command from "alchemy/Command";
import { Config, Effect, Layer } from "effect";

export default Alchemy.Stack(
  "KrakStackSite",
  {
    providers: Layer.merge(Command.providers(), Alchemy.RandomProvider()),
    state: Alchemy.localState(),
  },
  Effect.gen(function* () {
    const port = yield* Config.Port("PORT").pipe(Config.withDefault(3003));
    const site = yield* Command.Dev("Site", {
      command: "bun --bun vite dev --strictPort",
      port,
      env: {
        VITE_SITE_URL: `http://localhost:${port}`,
        APP_SECRET: yield* Alchemy.makeRandom("AppSecret"),
        OTEL_SERVICE_NAME: "krakstack-site-local",
        OTEL_SDK_DISABLED: "true",
        OTEL_EXPORTER_OTLP_ENDPOINT: "http://localhost:4318",
      },
    });
    return { url: site.url };
  }),
);
