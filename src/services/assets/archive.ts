import { Data, Effect, Option, Schema, Stream } from "effect";
import { Zip } from "effect/encoding";
import { Mime } from "effect/http";
import { AssetZipPath, assetFileMimeType } from "./schema.js";

export const zipByteLimit = 16 * 1024 * 1024;
export const expandedLimit = 32 * 1024 * 1024;
export class InvalidArchive extends Data.TaggedError("InvalidArchive") {}

// Zip.decode reads local headers only. Check that the central directory is
// complete, describes the same names, and does not mark entries as links.
const directoryNames = (bytes: Uint8Array) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (i: number) => view.getUint16(i, true);
  const u32 = (i: number) => view.getUint32(i, true);
  let end = bytes.length - 22;
  const first = Math.max(0, end - 65535);
  while (
    end >= first &&
    (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)
  )
    end--;
  if (
    end < first ||
    u32(end + 4) !== 0 ||
    u16(end + 8) !== u16(end + 10) ||
    u16(end + 10) > 4096
  )
    return;
  let offset = u32(end + 16);
  if (offset + u32(end + 12) !== end) return;
  const names = new Set<string>();
  const decoder = new TextDecoder();
  for (let i = 0; i < u16(end + 10); i++) {
    if (offset + 46 > end || u32(offset) !== 0x02014b50 || u16(offset + 8) & 1)
      return;
    const kind = u16(offset + 40) & 0o170000;
    const start = offset + 46;
    const stop = start + u16(offset + 28);
    const name = decoder.decode(bytes.subarray(start, stop)).normalize("NFC");
    if (
      names.has(name) ||
      (kind && kind !== (name.endsWith("/") ? 0o040000 : 0o100000))
    )
      return;
    names.add(name);
    offset = stop + u16(offset + 30) + u16(offset + 32);
  }
  return offset === end ? names : undefined;
};

export const unpack = Effect.fn("Assets.unpack")(function* (
  bytes: Uint8Array,
  {
    select,
    limit = expandedLimit,
    fileLimit = 4096,
  }: { select?: string | undefined; limit?: number; fileLimit?: number } = {},
) {
  if (bytes.length > zipByteLimit) return yield* new InvalidArchive();
  const names = directoryNames(bytes);
  if (!names?.size) return yield* new InvalidArchive();
  const files: Array<{ path: string; bytes: Uint8Array; mimeType: string }> =
    [];
  const directories = new Set<string>();
  const paths = new Set<string>();
  let remaining = limit;
  yield* Stream.make(bytes).pipe(
    Stream.pipeThroughChannel(Zip.decode()),
    Stream.runForEach(({ header, body }) =>
      Effect.gen(function* () {
        const raw = header.path.normalize("NFC");
        const path = raw.replace(/\/$/, "");
        const directory = header.type === "Directory";
        if (
          !names.delete(raw) ||
          !Schema.is(AssetZipPath)(path) ||
          paths.has(path) ||
          (!directory &&
            (directories.has(path) || files.length >= fileLimit)) ||
          (header.size ?? 0) > remaining
        )
          return yield* new InvalidArchive();
        paths.add(path);
        for (
          let i = path.indexOf("/");
          i !== -1;
          i = path.indexOf("/", i + 1)
        ) {
          const parent = path.slice(0, i);
          if (paths.has(parent) && !directories.has(parent))
            return yield* new InvalidArchive();
          directories.add(parent);
        }
        const checked = body.pipe(
          Stream.tap((chunk) => {
            remaining -= chunk.byteLength;
            return remaining < 0 || (directory && chunk.byteLength > 0)
              ? Effect.fail(new InvalidArchive())
              : Effect.void;
          }),
        );
        if (directory || (select !== undefined && path !== select)) {
          if (directory) directories.add(path);
          return yield* Stream.runDrain(checked);
        }
        files.push({
          path,
          bytes: yield* Stream.mkUint8Array(checked),
          mimeType: assetFileMimeType({
            name: path,
            type: Option.getOrElse(
              Mime.getType(path),
              () => "application/octet-stream",
            ),
          }),
        });
      }),
    ),
  );
  if (names.size) return yield* new InvalidArchive();
  return { directories: [...directories], files };
});
