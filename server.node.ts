import { createServer } from "node:http";
import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { Layer } from "effect";
import { port, server } from "./server.shared.ts";

server.pipe(
  Layer.provide(NodeHttpServer.layerConfig(() => createServer(), { port })),
  Layer.launch,
  NodeRuntime.runMain,
);
