import { Config, Effect, Layer } from "effect";
import {
  HttpEffect,
  HttpMiddleware,
  HttpRouter,
  HttpServerRequest,
  HttpServerResponse,
  HttpStaticServer,
} from "effect/http";

export const port = Config.Port("PORT").pipe(Config.withDefault(3000));

const entry = "./dist/server/index.js";
const routes = Layer.unwrap(
  Effect.gen(function* () {
    const site: {
      handler: (request: Request) => Promise<Response>;
      dispose: () => Promise<void>;
    } = yield* Effect.promise(() => import(entry));
    yield* Effect.addFinalizer(() => Effect.promise(site.dispose));
    const handle = HttpEffect.fromWebHandler(site.handler);
    const compress = HttpMiddleware.compression();
    const files = yield* HttpStaticServer.make({
      root: "./dist/client",
      index: undefined,
    });

    return HttpRouter.add("*", "*", (request) => {
      const { method, url } = request;
      if ((method !== "GET" && method !== "HEAD") || url.startsWith("/api/"))
        return handle;

      const path = url.split("?")[0]!;
      const at = (url: string) => {
        const cache = url.endsWith(".html")
          ? "no-cache"
          : url.startsWith("/assets/")
            ? "public, max-age=31536000, immutable"
            : "public, max-age=3600";
        return files.pipe(
          Effect.provideService(
            HttpServerRequest.HttpServerRequest,
            request.modify({ url }),
          ),
          Effect.map(HttpServerResponse.setHeader("cache-control", cache)),
        );
      };

      // Vite can emit either page.html or page/index.html for a prerender.
      return at(path).pipe(
        Effect.catchReason("HttpServerError", "RouteNotFound", (_, error) => {
          const page = path.replace(/\/index\.html$|\/$/, "");
          if (page === "") return at("/index.html");
          if (page === "/404" || path.startsWith("/assets/"))
            return Effect.fail(error);
          return at(`${page}.html`).pipe(
            Effect.catchReason("HttpServerError", "RouteNotFound", () =>
              at(`${page}/index.html`),
            ),
          );
        }),
        // Register compression only after a hit so it cannot affect SSR.
        Effect.flatMap((file) => compress(Effect.succeed(file))),
        Effect.catchReason("HttpServerError", "RouteNotFound", () => handle),
      );
    });
  }),
);

export const server = HttpRouter.serve(routes);
