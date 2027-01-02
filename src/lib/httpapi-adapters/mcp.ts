import { Effect, Layer } from "effect";
import { McpServer } from "effect/ai";
import { Toolkit, type HttpApiToolkitConfig } from "./toolkit";

const fromHttpApi = (config?: HttpApiToolkitConfig) =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      const { toolkit, handlers } = yield* Toolkit.fromHttpApi(config);
      yield* McpServer.registerToolkit(toolkit).pipe(Effect.provide(handlers));
    }),
  );

export const Mcp = { fromHttpApi };
