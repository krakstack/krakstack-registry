import { describe, expect, it } from "@effect/vitest";
import { Deferred, Effect, Fiber, Layer, Schema, Stream } from "effect";
import { TestClock } from "effect/testing";
import {
  LanguageModel,
  type Prompt,
  type Response as AiResponse,
  Toolkit,
} from "effect/ai";
import {
  FetchHttpClient,
  HttpClient,
  HttpClientResponse,
  HttpRouter,
  HttpServer,
} from "effect/http";
import { HttpApi, HttpApiBuilder, HttpApiClient } from "effect/http-api";

import { WebFetchToolkit, WebFetchToolkitLayer } from "@/lib/webfetch-toolkit";
import { AgentService } from "./index";
import { type AgentEvent, makeAgentApiGroup } from "./schema";

const finish: AiResponse.StreamPartEncoded = {
  type: "finish",
  reason: "stop",
  usage: {
    inputTokens: { total: 0, uncached: 0, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 0, text: 0, reasoning: 0 },
  },
};

const modelLayer = (response: Stream.Stream<AiResponse.StreamPartEncoded>) =>
  Layer.effect(
    LanguageModel.LanguageModel,
    LanguageModel.make({
      generateText: () => Effect.die("Expected streaming request"),
      streamText: () => response,
    }),
  );

const quietModel = modelLayer(
  Stream.fromEffect(Effect.sleep("15 seconds").pipe(Effect.as(finish))),
);

const agentStream = Effect.gen(function* () {
  const agent = yield* AgentService;
  const toolkit = yield* Toolkit.make();
  return yield* agent.stream({
    action: { type: "message", text: "Hello" },
    systemPrompt: "Reply briefly.",
    toolkit,
  });
}).pipe(Effect.provide(AgentService.layer));

describe("agent stream", () => {
  it.effect(
    "sends the attachment to the model without exporting its bytes in history",
    () =>
      Effect.gen(function* () {
        const data = new Uint8Array(400 * 1024);
        data.set(new TextEncoder().encode("%PDF-1.7\n"));
        const http = HttpClient.make((request) =>
          Effect.succeed(
            HttpClientResponse.fromWeb(
              request,
              new Response(data, {
                headers: { "content-type": "application/pdf" },
              }),
            ),
          ),
        );
        const toolkit = yield* WebFetchToolkit.pipe(
          Effect.provide(WebFetchToolkitLayer()),
          Effect.provideService(HttpClient.HttpClient, http),
        );

        const prompts: Prompt.Prompt[] = [];
        const model = yield* LanguageModel.make({
          generateText: () => Effect.die("Expected streaming request"),
          streamText: ({ prompt }) =>
            Stream.suspend((): Stream.Stream<AiResponse.StreamPartEncoded> => {
              prompts.push(prompt);
              return prompts.length === 1
                ? Stream.make(
                    {
                      type: "tool-call",
                      id: "fetch",
                      name: "webFetch",
                      params: { url: "https://example.com/document.pdf" },
                    } satisfies AiResponse.StreamPartEncoded,
                    {
                      ...finish,
                      reason: "tool-calls",
                    } satisfies AiResponse.StreamPartEncoded,
                  )
                : Stream.succeed(finish);
            }),
        });
        const agent = yield* AgentService;
        const events = yield* agent
          .stream({
            action: { type: "message", text: "Read the PDF." },
            systemPrompt: "Reply briefly.",
            toolkit,
          })
          .pipe(
            Effect.flatMap(Stream.runCollect),
            Effect.provideService(LanguageModel.LanguageModel, model),
          );

        const toolMessage = prompts[1]?.content.find(
          (message) => message.role === "tool",
        );
        const result = toolMessage?.content.find(
          (part) => part.type === "tool-result",
        );
        expect(result?.modelOutput).toContainEqual(
          expect.objectContaining({
            type: "file",
            mediaType: "application/pdf",
            data,
          }),
        );
        const history = events.find((event) => event.type === "history");
        expect(history?.value).toContain(
          "[application/pdf document.pdf omitted]",
        );
        expect(history?.value.length).toBeLessThan(500_000);
      }).pipe(Effect.provide(AgentService.layer)),
  );

  it.effect("renders a Markdown snapshot from an unfinished code fence", () =>
    Effect.gen(function* () {
      const model = modelLayer(
        Stream.make(
          { type: "text-start", id: "reply" },
          {
            type: "text-delta",
            id: "reply",
            delta: "```ts\nconst answer = 42;",
          },
          { type: "text-end", id: "reply" },
          finish,
        ),
      );
      const events = yield* agentStream.pipe(
        Effect.flatMap(Stream.runCollect),
        Effect.provide(model),
      );
      const snapshot = events.find(
        (event) => event.type === "markdown-snapshot",
      );
      expect(snapshot?.html).toContain('<markdown-code-block data-index="0">');
      expect(snapshot?.codeBlocks).toEqual([
        { language: "ts", code: "const answer = 42;" },
      ]);
    }),
  );

  it.effect(
    "emits heartbeats during silence and terminates with the response",
    () =>
      Effect.gen(function* () {
        const events: Array<AgentEvent> = [];
        const started = yield* Deferred.make<void>();
        const model = modelLayer(
          Stream.fromEffect(
            Deferred.succeed(started, undefined).pipe(
              Effect.andThen(Effect.sleep("15 seconds")),
              Effect.as(finish),
            ),
          ),
        );
        const fiber = yield* agentStream.pipe(
          Effect.flatMap((stream) =>
            Stream.runForEach(stream, (event) =>
              Effect.sync(() => {
                events.push(event);
              }),
            ),
          ),
          Effect.provide(model),
          Effect.forkChild,
        );

        yield* Deferred.await(started);
        yield* TestClock.adjust("6 seconds");
        expect(events[0]?.type).toBe("message-start");
        expect(events.some((event) => event.type === "heartbeat")).toBe(true);
        expect(events.some((event) => event.type === "finish")).toBe(false);

        yield* TestClock.adjust("10 seconds");
        yield* Fiber.join(fiber);
        expect(events.at(-1)?.type).toBe("finish");
        const count = events.length;
        yield* TestClock.adjust("10 seconds");
        expect(events).toHaveLength(count);
      }),
  );

  it.effect(
    "cancels the model and heartbeat producer when consumption stops",
    () =>
      Effect.gen(function* () {
        const started = yield* Deferred.make<void>();
        const interrupted = yield* Deferred.make<void>();
        const model = modelLayer(
          Stream.fromEffect(
            Deferred.succeed(started, undefined).pipe(
              Effect.andThen(Effect.never),
              Effect.onInterrupt(() =>
                Deferred.succeed(interrupted, undefined),
              ),
            ),
          ),
        );
        const events: Array<AgentEvent> = [];
        const heartbeat = yield* Deferred.make<void>();
        const fiber = yield* agentStream.pipe(
          Effect.flatMap((stream) =>
            Stream.runForEach(stream, (event) =>
              Effect.sync(() => {
                events.push(event);
              }).pipe(
                Effect.andThen(
                  event.type === "heartbeat"
                    ? Deferred.succeed(heartbeat, undefined)
                    : Effect.void,
                ),
              ),
            ),
          ),
          Effect.provide(model),
          Effect.forkChild,
        );
        yield* Deferred.await(started);
        yield* TestClock.adjust("6 seconds");
        yield* Deferred.await(heartbeat);
        yield* Fiber.interrupt(fiber);
        expect(events.map((event) => event.type)).toEqual([
          "message-start",
          "heartbeat",
        ]);
        yield* Deferred.await(interrupted);
      }),
  );

  it.live.skipIf(typeof Bun === "undefined")(
    "keeps Bun's default HTTP connection alive across 15 seconds of model silence",
    () =>
      Effect.gen(function* () {
        const api = HttpApi.make("HeartbeatTest").add(
          makeAgentApiGroup(Schema.Never),
        );
        const group = HttpApiBuilder.group(api, "agent", (handlers) =>
          handlers.handle("stream", () =>
            agentStream.pipe(Effect.provide(quietModel), Effect.orDie),
          ),
        );
        const web = HttpRouter.toWebHandler(
          HttpApiBuilder.layer(api).pipe(
            Layer.provide(group),
            Layer.provide(HttpServer.layerServices),
          ),
          { disableLogger: true },
        );
        yield* Effect.addFinalizer(() => Effect.promise(() => web.dispose()));
        const server = yield* Effect.acquireRelease(
          Effect.sync(() =>
            Bun.serve({
              hostname: "127.0.0.1",
              port: 0,
              fetch: (request) => web.handler(request),
            }),
          ),
          (server) => Effect.promise(() => server.stop(true)),
        );
        const client = yield* HttpApiClient.make(api, { baseUrl: server.url });
        const stream = yield* client.agent.stream({
          payload: { action: { type: "message", text: "Hello" } },
        });
        const events = yield* Stream.runCollect(stream);
        expect(
          events.filter((event) => event.type === "heartbeat").length,
        ).toBeGreaterThanOrEqual(2);
        expect(events.at(-1)?.type).toBe("finish");
      }).pipe(Effect.scoped, Effect.provide(FetchHttpClient.layer)),
    { timeout: 25000 },
  );
});
