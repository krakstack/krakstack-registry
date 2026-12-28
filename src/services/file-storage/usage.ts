import { FileStorage } from "@krak-stack/registry/file-storage";
import { Effect } from "effect";

export const saveReport = (key: string, text: string) =>
  Effect.gen(function* () {
    const files = yield* FileStorage;
    const bytes = new TextEncoder().encode(text);
    yield* files.write(key, bytes, "text/plain; charset=utf-8");
    return yield* files.size(key);
  });
