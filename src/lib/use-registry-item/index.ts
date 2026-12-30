import { useEffect, useState } from "react";
import { Effect, Fiber, Schema } from "effect";
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http";

type RegistryItemMetadata = {
  name: string;
  title?: string;
  description?: string;
};

const RegistryItemMetadata = Schema.Struct({
  name: Schema.String,
  title: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}).annotate({ identifier: "RegistryItemMetadata" });

export function useRegistryItem(slug: string, fallback: RegistryItemMetadata) {
  const [item, setItem] = useState(fallback);

  useEffect(() => {
    const fiber = HttpClient.get(`/r/${slug}.json`).pipe(
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.flatMap(HttpClientResponse.schemaBodyJson(RegistryItemMetadata)),
      Effect.provide(FetchHttpClient.layer),
      Effect.orElseSucceed(() => fallback),
      Effect.map((metadata) => setItem(metadata)),
      Effect.runFork,
    );
    return () => {
      Effect.runFork(Fiber.interrupt(fiber));
    };
  }, [fallback, slug]);

  return item;
}
