import { Config, Effect, Layer, Option } from "effect";
import { HttpServer } from "effect/http";
import { NodeFileSystem } from "@effect/platform-node";
import { HttpApiOtlp } from "@krak-stack/registry/opentelemetry/api";
import { Otlp } from "@krak-stack/registry/opentelemetry";
import { Events } from "@krak-stack/registry/events";
import { BrowserCrypto } from "@effect/platform-browser";
import {
  HttpApiBuilder,
  HttpApiError,
  HttpApiMiddleware,
  HttpApiScalar,
} from "effect/http-api";
import {
  healthHandler,
  HealthService,
} from "@krak-stack/registry/service-health";

import { EmailPreviewValidation, KrakStackSiteApi } from "@/api";
import { assetsReferenceLayer } from "@/lib/assets-reference.server";
import { Docs } from "@/services/docs";

const registry = HttpApiBuilder.group(
  KrakStackSiteApi,
  "registry",
  (handlers) =>
    handlers.handle(
      "emailPreview",
      Effect.fnUntraced(function* ({ payload }) {
        const { renderEmailDocument } = yield* Effect.promise(
          () => import("@/lib/email-document/render"),
        );
        return yield* renderEmailDocument(payload).pipe(
          Effect.mapError((error) =>
            error.reason === "render-failed"
              ? new HttpApiError.InternalServerError()
              : new HttpApiError.BadRequest(),
          ),
        );
      }),
    ),
);

const api = HttpApiBuilder.layer(KrakStackSiteApi, {
  openapiPath: "/api/openapi.json",
}).pipe(
  Layer.provide([
    HttpApiBuilder.group(KrakStackSiteApi, "health", healthHandler),
    HttpApiBuilder.group(KrakStackSiteApi, "docs", Docs.apiHandlers),
    registry,
  ]),
  Layer.provide(
    HttpApiMiddleware.layerSchemaErrorTransform(
      EmailPreviewValidation,
      (error) =>
        error.kind === "Payload"
          ? Effect.fail(new HttpApiError.BadRequest())
          : Effect.fail(error),
    ),
  ),
);

const telemetryLayer = Layer.unwrap(
  Config.all({
    endpoint: Config.option(Config.URL("OTEL_EXPORTER_OTLP_ENDPOINT")),
    secret: Config.option(Config.Redacted("APP_SECRET")),
    origin: Config.option(Config.URL("VITE_SITE_URL")),
  }).pipe(
    Effect.map(({ endpoint, secret, origin }) =>
      Option.isSome(endpoint) && Option.isSome(secret) && Option.isSome(origin)
        ? HttpApiOtlp.layer.pipe(
            Layer.provide(Events.ingestionLayer),
            Layer.provideMerge(
              Events.layerWith({
                geolocation: "cloudflare",
                requireConsent: false,
                secret: secret.value,
                origin: origin.value.origin,
              }).pipe(
                Layer.provide(BrowserCrypto.layer),
                Layer.provideMerge(Otlp.layer),
              ),
            ),
          )
        : Otlp.layer,
    ),
  ),
);

export const http = Layer.mergeAll(
  api,
  HttpApiScalar.layer(KrakStackSiteApi, { path: "/api/docs" }),
  assetsReferenceLayer,
).pipe(
  Layer.provideMerge(HealthService.layer),
  Layer.provideMerge(telemetryLayer),
  Layer.provide(HttpServer.layerServices),
);

export const docsLayer = Docs.layer({
  contentDir: import.meta.env.PROD ? "dist/client/content" : "public/content",
  cache: import.meta.env.PROD,
}).pipe(Layer.provide(NodeFileSystem.layer));
