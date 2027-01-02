# HttpApi Adapters

Use one Effect `HttpApi` to build a CLI, give an agent tools, or register tools on an MCP server. Each adapter works independently. The examples below use the same request: `GET /books/b42?edition=2`.

| Adapter                  | What you get                                                    |
| ------------------------ | --------------------------------------------------------------- |
| `HttpApiAdapter.layer()` | A catalogue of selected operations and a generated HTTP client  |
| `Cli.fromHttpApi()`      | `{ command, run }` for `library books get-book b42 --edition 2` |
| `Toolkit.fromHttpApi()`  | `{ toolkit, handlers }` for an agent to call `books_getBook`    |
| `Mcp.fromHttpApi()`      | A layer that registers `books_getBook` on your MCP server       |

<!-- service-setup -->

## Select operations with HttpApiAdapter

Save the example as `library.ts`. Replace `api` with your API definition and `baseUrl` with the address of its running server. Keep the exports you need.

**By default, all documented GET, POST, PUT, PATCH and DELETE operations are included.** The example restricts access to one GET operation. `include` receives the OpenAPI operation ID before the CLI or toolkit renames it.

To inspect the selection without sending a request, add this to `library.ts`:

```ts
const names = Effect.gen(function* () {
  const adapter = yield* HttpApiAdapter;
  return adapter.operations.map(({ name }) => name);
}).pipe(Effect.provide(adapterLayer));
```

For authenticated APIs, replace `FetchHttpClient.layer` with a client that supplies credentials. Keep authorization on the server. Use separate adapter layers when your CLI and agent need different permissions.

## Run a command with Cli

For Node, install `@effect/platform-node` matching your Effect version. Save this entry point as `cli.ts`:

```ts
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Effect } from "effect";
import { runCli } from "./library";

runCli(process.argv.slice(2)).pipe(
  Effect.provide(NodeServices.layer),
  NodeRuntime.runMain,
);
```

```sh
npx tsx cli.ts list
npx tsx cli.ts books get-book --help
npx tsx cli.ts books get-book b42 --edition 2
```

Use a Node runtime or TypeScript runner configured for your project's imports. `b42` fills `:id`; the CLI parses `--edition 2` as an integer. Headers, query parameters and top-level body fields become flags. Pass objects and arrays as JSON. Results print as JSON and streams as NDJSON. Use the returned `command` to embed these commands in an existing Effect CLI.

## Give an agent tools with Toolkit

`askLibrary` provides the generated handlers to `LanguageModel.generateText`. Supply your configured model layer:

```ts
import { Effect } from "effect";
import { askLibrary } from "./library";

const answer = askLibrary("What is the title of book b42, edition 2?").pipe(
  Effect.provide(modelLayer),
);
```

The model can call `books_getBook` with the following input. Use decoded types: `edition` is a number.

```json
{ "params": { "id": "b42" }, "query": { "edition": 2 } }
```

Agent writes require approval by default. Customize `needsApproval`, `strict` or `transformResult` in `Toolkit.fromHttpApi()`. For example, use `transformResult` to redact sensitive fields before returning data to the model. CLI commands do not prompt for approval.

## Register tools with Mcp

`Mcp.fromHttpApi()` accepts the toolkit options and registers the tools and handlers together. The example supplies `McpServer.layerHttp` for transport. Merge `mcpLayer` with the routes in your existing Effect HTTP server:

```ts
import { Layer } from "effect";
import { mcpLayer } from "./library";

const routes = Layer.merge(applicationRoutes, mcpLayer);
```

Connect an MCP client to `/api/mcp`. After initialization, `tools/list` should include `books_getBook`. Call it with the same arguments as the agent:

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "books_getBook",
    "arguments": { "params": { "id": "b42" }, "query": { "edition": 2 } }
  }
}
```

**MCP calls bypass the language model’s `needsApproval` check.** A registered write can run without a prompt. Keep `methods: ["get"]` for read-only servers. Authenticate MCP clients and authorize each call in your application. Never pass credentials as tool arguments.
