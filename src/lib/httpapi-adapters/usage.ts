import { Cli, HttpApiAdapter, Mcp, Toolkit } from "@/lib/httpapi-adapters";
import { Effect, Layer, Schema } from "effect";
import { LanguageModel, McpProtocol, McpServer } from "effect/ai";
import { FetchHttpClient } from "effect/http";
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiGroup,
  OpenApi,
} from "effect/http-api";

const api = HttpApi.make("Library")
  .annotateMerge(
    OpenApi.annotations({
      title: "Library",
      version: "1.0.0",
      description: "Search the library catalogue.",
    }),
  )
  .add(
    HttpApiGroup.make("books")
      .annotateMerge(
        OpenApi.annotations({
          title: "Books",
          description: "Look up published editions.",
        }),
      )
      .add(
        HttpApiEndpoint.get("getBook", "/books/:id", {
          params: Schema.Struct({ id: Schema.String }),
          query: Schema.Struct({ edition: Schema.Int }),
          success: Schema.Struct({ title: Schema.String }),
        }).annotateMerge(
          OpenApi.annotations({
            summary: "Look up a book",
            description: "Find the title of a book by ID and edition.",
          }),
        ),
      ),
  );

export const adapterLayer = HttpApiAdapter.layer({
  api,
  baseUrl: "https://library.example.com",
  methods: ["get"],
  include: ({ operation }) => operation.operationId === "books.getBook",
}).pipe(Layer.provide(FetchHttpClient.layer));

export const runCli = (args: readonly string[]) =>
  Effect.gen(function* () {
    const { run } = yield* Cli.fromHttpApi();
    yield* run(args);
  }).pipe(Effect.provide(adapterLayer));

export const askLibrary = (prompt: string) =>
  Effect.gen(function* () {
    const { toolkit, handlers } = yield* Toolkit.fromHttpApi();
    return yield* LanguageModel.generateText({ prompt, toolkit }).pipe(
      Effect.provide(handlers),
    );
  }).pipe(Effect.provide(adapterLayer));

export const mcpLayer = Mcp.fromHttpApi().pipe(
  Layer.provideMerge(
    McpServer.layerHttp({
      name: "library",
      version: "1.0.0",
      path: "/api/mcp",
      protocols: [McpProtocol.v2025_11_25],
    }),
  ),
  Layer.provide(adapterLayer),
);
