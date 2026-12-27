import { AgentService } from "@krak-stack/registry/agent";
import { ClamAV, ClamAVTransport } from "@krak-stack/registry/clamav";
import { Docs } from "@krak-stack/registry/docs";
import { HealthService } from "@krak-stack/registry/service-health";
import { NotificationService } from "@krak-stack/registry/service-notification";
import { Speech } from "@krak-stack/registry/speech";
import { ConfigProvider, Effect, FileSystem, Layer, Redacted } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { CloudflareAIGateway } from "./cloudflare-ai-gateway";
import { EmbeddingLayer } from "./embedding";

// Exercise service composition without external providers, credentials or network calls.
export const runtimeContract = Effect.gen(function* () {
  let sent = false;
  const notification = NotificationService.makeLayer([
    {
      key: "test",
      send: () =>
        Effect.sync(() => {
          sent = true;
        }),
    },
  ]);
  yield* NotificationService.use((service) =>
    service.send({ test: "message" }),
  ).pipe(Effect.provide(notification));
  const health = yield* HealthService.use((service) => service.ready()).pipe(
    Effect.provide(HealthService.layer),
  );
  const docs = yield* Docs.use((service) => service.navigation("en")).pipe(
    Effect.provide(
      Docs.layer({ contentDir: "content" }).pipe(
        Layer.provide(
          FileSystem.layerNoop({ readDirectory: () => Effect.succeed([]) }),
        ),
      ),
    ),
  );
  const scan = yield* ClamAV.use((service) =>
    service.scan({ bytes: new Uint8Array() }),
  ).pipe(
    Effect.provide(ClamAV.layerWith({ host: "localhost", port: 3310 })),
    Effect.provideService(ClamAVTransport, () =>
      Effect.die("Unexpected socket"),
    ),
  );
  const speech = yield* Speech.make({
    baseUrl: "https://example.com/accounts/test/ai/v1",
    apiKey: Redacted.make("test"),
    gatewayId: "test",
  }).pipe(
    Effect.provideService(
      HttpClient.HttpClient,
      HttpClient.make((request) =>
        Effect.succeed(
          HttpClientResponse.fromWeb(
            request,
            Response.json({ success: true, result: { text: " hello " } }),
          ),
        ),
      ),
    ),
  );
  const transcription = yield* speech.transcribe({
    audio: new Uint8Array([1]),
    mimeType: "audio/wav",
  });
  yield* Layer.build(
    Layer.mergeAll(
      AgentService.layer,
      CloudflareAIGateway.layer,
      EmbeddingLayer,
    ),
  ).pipe(
    Effect.provide(
      ConfigProvider.layer(
        ConfigProvider.fromUnknown({
          AI_GATEWAY_BASE_URL: "https://example.com",
          AI_GATEWAY_API_KEY: "test",
          AI_GATEWAY_ID: "test",
          EMBEDDINGS_URL: "https://example.com",
          EMBEDDINGS_MODEL: "test",
          EMBEDDINGS_DIMENSIONS: 3,
        }),
      ),
    ),
  );
  return (
    sent &&
    health.status === "UP" &&
    docs.length === 0 &&
    scan._tag === "Unscannable" &&
    transcription.text === "hello"
  );
}).pipe(Effect.scoped);
