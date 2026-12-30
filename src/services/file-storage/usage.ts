import { FileStorage } from "@krak-stack/registry/file-storage";
import { Effect } from "effect";

export const saveReport = Effect.fn("Reports.save")(function* (
  key: string,
  text: string,
) {
  const files = yield* FileStorage;
  const bytes = new TextEncoder().encode(text);
  yield* files.write(key, bytes, "text/plain; charset=utf-8");
  return yield* files.size(key);
});
