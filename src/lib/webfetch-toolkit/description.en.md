# Web Fetch Toolkit

`webfetch-toolkit` reads a known public HTTPS URL with Effect `HttpClient`. It prefers Markdown when the site offers it and returns Markdown, plain text, HTML, XHTML, JSON, XML, and SVG as UTF-8 source text. It passes PDF, PNG, JPEG, GIF, and WebP as file parts. The model and its adapter must support the file type in tool outputs. Other binary formats are unsupported.

`WebFetchToolkit` defines the fixed tool contract. `WebFetchToolkitLayer(options?)` supplies the implementation and validates limits during layer acquisition. The host only needs to provide an Effect HTTP client.

<!-- service-setup -->

## Compose With An Agent

```ts
import { Effect, Layer } from "effect";
import { Toolkit } from "effect/ai";
import { FetchHttpClient } from "effect/http";
import { WebFetchToolkit, WebFetchToolkitLayer } from "@/lib/webfetch-toolkit";

const toolkitDefinition = Toolkit.merge(application.toolkit, WebFetchToolkit);
const webFetchLayer = WebFetchToolkitLayer({
  maxResponseBytes: 5 * 1024 * 1024,
  maxContentCharacters: 50_000,
}).pipe(Layer.provide(FetchHttpClient.layer));
const toolsLayer = Layer.mergeAll(application.layer, webFetchLayer);
const toolkit = yield * toolkitDefinition.pipe(Effect.provide(toolsLayer));

const events =
  yield *
  agent.stream({
    action: request.action,
    history: request.history,
    systemPrompt: application.systemPrompt,
    toolkit,
  });
```

`application`, `agent`, and `request` belong to the consuming application. Definitions remain available synchronously for inspection and composition, independently of handler dependencies.

## Options

- `maxResponseBytes` defaults to 2 MiB and may be configured up to 20 MiB.
- `maxContentCharacters` defaults to 30,000 and may be configured up to 200,000 characters.
- `allowAttachments` defaults to `true`. Set it to `false` when the model adapter accepts only text tool results. The toolkit then returns `unsupported-content` for PDF and raster image responses.

Invalid options fail during handler layer acquisition rather than throwing synchronously. The tool allows up to 20 seconds to receive the response headers and another 20 seconds to read the body.

## Tool Contract

The model calls `webFetch` with one `url`. Successful results contain the original URL, normalized content type, source text or an attachment summary, and a `truncated` flag. Attachments use the response byte limit and are passed through unchanged; the character limit applies only to source text. Failures use `blocked`, `invalid-response`, `too-large`, `unavailable`, or `unsupported-content`.

The KrakStack Agent sends attachments to the model during the turn that fetched them. Client history keeps only their text summaries, so a later turn must fetch the file again to inspect its contents.

## Security

The request schema requires HTTPS, rejects URL credentials and custom ports, and blocks single-label/internal hostnames and literal IP addresses. Responses have time, byte, content-type, and model-context limits. Fetched content is untrusted data and must never authorize privileged actions.

Hostname validation cannot prevent a public DNS name from resolving to a private address or changing between resolution and connection. Production deployments should enforce outbound network policy through a proxy, firewall, or runtime that blocks loopback, private, link-local, and cloud metadata ranges, and should validate redirect destinations. Apply authentication, per-user quotas, and concurrency limits at the agent endpoint.
