import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer, Schema, Stream } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";

import {
  WebFetchRequest,
  WebFetchToolkit,
  WebFetchToolkitLayer,
} from "./webfetch-toolkit";

describe("web fetch toolkit", () => {
  it.effect("rejects invalid options during handler layer acquisition", () =>
    Effect.gen(function* () {
      const error = yield* WebFetchToolkit.pipe(
        Effect.provide(
          WebFetchToolkitLayer({ maxResponseBytes: 0 }).pipe(
            Layer.provideMerge(
              Layer.succeed(
                HttpClient.HttpClient,
                HttpClient.make(() =>
                  Effect.die("HTTP must not run for invalid options"),
                ),
              ),
            ),
          ),
        ),
        Effect.flip,
      );
      expect(error.message).toContain("maxResponseBytes");
    }),
  );
  it.effect("returns the source of a public HTML page", () => {
    const html = "<main><h1>Effect</h1><p>Typed effects.</p></main>";
    const client = HttpClient.make((request) =>
      Effect.succeed(
        HttpClientResponse.fromWeb(
          request,
          new Response(html, {
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
        ),
      ),
    );

    return Effect.gen(function* () {
      const toolkit = yield* WebFetchToolkit;
      const resultStream = yield* toolkit.handle("webFetch", {
        url: "https://effect.website/docs",
      });
      const results = Array.from(yield* Stream.runCollect(resultStream));

      expect(results).toHaveLength(1);
      expect(results[0]?.isFailure).toBe(false);
      expect(results[0]?.result).toMatchObject({
        url: "https://effect.website/docs",
        contentType: "text/html",
        content: html,
        truncated: false,
      });
    }).pipe(
      Effect.provide(WebFetchToolkitLayer()),
      Effect.provideService(HttpClient.HttpClient, client),
    );
  });

  for (const { contentType, data } of [
    {
      contentType: "application/pdf",
      data: new TextEncoder().encode("%PDF-1.7\n"),
    },
    {
      contentType: "image/png",
      data: Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    },
    { contentType: "image/jpeg", data: Uint8Array.of(0xff, 0xd8, 0xff, 0xe0) },
    { contentType: "image/gif", data: new TextEncoder().encode("GIF89a") },
    {
      contentType: "image/webp",
      data: new TextEncoder().encode("RIFF\u0004\u0000\u0000\u0000WEBP"),
    },
  ]) {
    it.effect(`passes ${contentType} bytes to the model as a file part`, () => {
      const client = HttpClient.make((request) =>
        Effect.succeed(
          HttpClientResponse.fromWeb(
            request,
            new Response(data, { headers: { "content-type": contentType } }),
          ),
        ),
      );

      return Effect.gen(function* () {
        const toolkit = yield* WebFetchToolkit;
        const resultStream = yield* toolkit.handle("webFetch", {
          url: "https://example.com/file",
        });
        const [result] = yield* Stream.runCollect(resultStream);

        expect(result?.isFailure).toBe(false);
        expect(result?.result).toMatchObject({ contentType, truncated: false });
        expect(result?.modelOutput).toContainEqual(
          expect.objectContaining({
            type: "file",
            mediaType: contentType,
            data,
          }),
        );
      }).pipe(
        Effect.provide(WebFetchToolkitLayer()),
        Effect.provideService(HttpClient.HttpClient, client),
      );
    });
  }

  it("rejects unsafe URL forms", () => {
    const decode = Schema.decodeUnknownExit(WebFetchRequest);

    expect(decode({ url: "http://example.com" })._tag).toBe("Failure");
    expect(decode({ url: "https://localhost" })._tag).toBe("Failure");
    expect(decode({ url: "https://127.0.0.1" })._tag).toBe("Failure");
    expect(decode({ url: "https://user:pass@example.com" })._tag).toBe(
      "Failure",
    );
    expect(decode({ url: "https://example.com:8443" })._tag).toBe("Failure");
  });

  for (const { title, status, headers, code, message } of [
    {
      title: "reports a Cloudflare browser challenge as blocked",
      status: 403,
      headers: new Headers({ "cf-mitigated": "challenge" }),
      code: "blocked",
      message: "browser challenge (HTTP 403)",
    },
    {
      title: "reports an AWS WAF 202 challenge as blocked rather than success",
      status: 202,
      headers: new Headers({ "x-amzn-waf-action": "challenge" }),
      code: "blocked",
      message: "browser challenge (HTTP 202)",
    },
    {
      title: "reports an AWS WAF CAPTCHA as blocked",
      status: 405,
      headers: new Headers({ "x-amzn-waf-action": "captcha" }),
      code: "blocked",
      message: "CAPTCHA (HTTP 405)",
    },
    {
      title: "identifies a 401 as requiring authentication",
      status: 401,
      headers: new Headers(),
      code: "unavailable",
      message: "requires authentication (HTTP 401)",
    },
    {
      title: "does not mistake an ordinary 403 for a browser challenge",
      status: 403,
      headers: new Headers({ server: "cloudflare" }),
      code: "unavailable",
      message: "denied access to the page (HTTP 403)",
    },
    {
      title: "reports the wait time on a rate-limited response",
      status: 429,
      headers: new Headers({ "retry-after": "60" }),
      code: "unavailable",
      message:
        "The site rate-limited the request (HTTP 429). The site asks callers to wait 60 seconds.",
    },
    {
      title: "reports a Retry-After date on a rate-limited response",
      status: 429,
      headers: new Headers({ "retry-after": "Thu, 10 Dec 2026 16:00:00 GMT" }),
      code: "unavailable",
      message:
        "The site rate-limited the request (HTTP 429). The site asks callers to wait until Thu, 10 Dec 2026 16:00:00 GMT.",
    },
    {
      title: "does not echo a malformed Retry-After header",
      status: 429,
      headers: new Headers({ "retry-after": "untrusted text" }),
      code: "unavailable",
      message: "The site rate-limited the request (HTTP 429).",
    },
    {
      title: "falls back to the status for other HTTP failures",
      status: 500,
      headers: new Headers(),
      code: "unavailable",
      message: "could not be fetched (HTTP 500)",
    },
  ]) {
    it.effect(title, () => {
      const client = HttpClient.make((request) =>
        Effect.succeed(
          HttpClientResponse.fromWeb(
            request,
            new Response("This response must not be extracted", {
              status,
              headers,
            }),
          ),
        ),
      );

      return Effect.gen(function* () {
        const toolkit = yield* WebFetchToolkit;
        const resultStream = yield* toolkit.handle("webFetch", {
          url: "https://example.com/",
        });
        const results = Array.from(yield* Stream.runCollect(resultStream));

        expect(results[0]?.isFailure).toBe(true);
        expect(results[0]?.result).toMatchObject({
          code,
          message: status === 429 ? message : expect.stringContaining(message),
        });
      }).pipe(
        Effect.provide(WebFetchToolkitLayer()),
        Effect.provideService(HttpClient.HttpClient, client),
      );
    });
  }

  for (const { title, body, headers, code, allowAttachments = true } of [
    {
      title: "rejects a response with an oversized Content-Length",
      body: "small",
      headers: new Headers({
        "content-type": "text/plain",
        "content-length": "6",
      }),
      code: "too-large",
    },
    {
      title: "rejects an oversized body without a Content-Length",
      body: "é😀",
      headers: new Headers({ "content-type": "text/plain" }),
      code: "too-large",
    },
    {
      title: "rejects unsupported binary responses",
      body: "data",
      headers: new Headers({ "content-type": "application/octet-stream" }),
      code: "unsupported-content",
    },
    {
      title: "rejects HTML mislabeled as a PDF",
      body: "<p/>",
      headers: new Headers({ "content-type": "application/pdf" }),
      code: "invalid-response",
    },
    {
      title: "rejects PDFs when attachments are disabled",
      body: "%PDF-",
      headers: new Headers({ "content-type": "application/pdf" }),
      code: "unsupported-content",
      allowAttachments: false,
    },
  ]) {
    it.effect(title, () => {
      const client = HttpClient.make((request) =>
        Effect.succeed(
          HttpClientResponse.fromWeb(request, new Response(body, { headers })),
        ),
      );

      return Effect.gen(function* () {
        const toolkit = yield* WebFetchToolkit;
        const resultStream = yield* toolkit.handle("webFetch", {
          url: "https://example.com/document",
        });
        const results = Array.from(yield* Stream.runCollect(resultStream));

        expect(results[0]?.isFailure).toBe(true);
        expect(results[0]?.result).toMatchObject({ code });
        expect(results[0]?.modelOutput).toBeUndefined();
      }).pipe(
        Effect.provide(
          WebFetchToolkitLayer({ maxResponseBytes: 5, allowAttachments }),
        ),
        Effect.provideService(HttpClient.HttpClient, client),
      );
    });
  }

  it.effect("applies consumer content limits", () => {
    const client = HttpClient.make((request) =>
      Effect.succeed(
        HttpClientResponse.fromWeb(
          request,
          new Response("abcdefghij", {
            headers: { "content-type": "text/plain" },
          }),
        ),
      ),
    );

    return Effect.gen(function* () {
      const toolkit = yield* WebFetchToolkit;
      const resultStream = yield* toolkit.handle("webFetch", {
        url: "https://example.com/document.txt",
      });
      const results = Array.from(yield* Stream.runCollect(resultStream));

      expect(results[0]?.result).toMatchObject({
        content: "abcde",
        truncated: true,
      });
    }).pipe(
      Effect.provide(WebFetchToolkitLayer({ maxContentCharacters: 5 })),
      Effect.provideService(HttpClient.HttpClient, client),
    );
  });
});
