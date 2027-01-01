import { BunHttpServer, BunRuntime } from "@effect/platform-bun";
import { Config, Layer } from "effect";
import { port, server } from "./server.shared.ts";

server.pipe(
  Layer.provide(
    BunHttpServer.layerConfig({ port, idleTimeout: Config.succeed(10) }),
  ),
  Layer.launch,
  BunRuntime.runMain,
);
