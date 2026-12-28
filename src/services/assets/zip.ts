import { Effect } from "effect";
import { AssetUploadInvalid } from "./api.schema.js";
import { unpack } from "./archive.js";
import type { AssetScanner } from "./scanning/index.js";
export { zipByteLimit } from "./archive.js";

export const unpackZip = (bytes: Uint8Array, select?: string) =>
  unpack(bytes, { select }).pipe(
    Effect.mapError(
      () =>
        new AssetUploadInvalid({
          message: "Invalid, unsafe or oversized ZIP archive",
        }),
    ),
  );

export const scanZipFolder = Effect.fn("Assets.scanZipFolder")(function* (
  bytes: Uint8Array,
  scanner: AssetScanner["Service"],
  maxFileBytes: number,
) {
  const folder = yield* unpackZip(bytes);
  if (!folder.files.length) return { status: "invalid" } as const;
  for (const file of folder.files) {
    if (file.bytes.length > maxFileBytes) return { status: "invalid" } as const;
    const verdict = yield* scanner.scan({ bytes: file.bytes });
    if (verdict._tag !== "Clean")
      return {
        status: verdict._tag === "Detected" ? "rejected" : "unscannable",
      } as const;
  }
  return { status: "clean" } as const;
});
