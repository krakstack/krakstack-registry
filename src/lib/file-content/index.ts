import { Effect, Schema, Stream } from "effect";

export const AttachmentMediaType = Schema.Literals([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
]).annotate({ identifier: "FileAttachmentMediaType" });

export const isAttachmentMediaType = Schema.is(AttachmentMediaType);
export const MAX_FILE_TEXT_BYTES = 512 * 1024;

const utf8 = new TextEncoder();
const signatureAt = (
  signature: ArrayLike<number> & Iterable<number>,
  offset = 0,
) =>
  Schema.makeFilter((bytes: Uint8Array) =>
    Array.from(signature).every((byte, index) => bytes[offset + index] === byte)
      ? undefined
      : "Expected a matching file signature",
  );

const attachmentBytes = {
  "application/pdf": Schema.Uint8Array.check(signatureAt(utf8.encode("%PDF-"))),
  "image/png": Schema.Uint8Array.check(
    signatureAt([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  ),
  "image/jpeg": Schema.Uint8Array.check(signatureAt([0xff, 0xd8, 0xff])),
  "image/gif": Schema.Union([
    Schema.Uint8Array.check(signatureAt(utf8.encode("GIF87a"))),
    Schema.Uint8Array.check(signatureAt(utf8.encode("GIF89a"))),
  ]),
  "image/webp": Schema.Uint8Array.check(
    signatureAt(utf8.encode("RIFF")),
    signatureAt(utf8.encode("WEBP"), 8),
  ),
};

export const boundFileBytes = <E, R, TooLarge>(
  body: Stream.Stream<Uint8Array, E, R>,
  maxBytes: number,
  tooLarge: () => TooLarge,
) =>
  body.pipe(
    Stream.mapAccumEffect(
      () => 0,
      (total, chunk) => {
        const bytesRead = total + chunk.byteLength;
        return bytesRead > maxBytes
          ? Effect.fail(tooLarge())
          : Effect.succeed([bytesRead, [chunk]]);
      },
    ),
  );

export const collectFileBytes = <E, R>(body: Stream.Stream<Uint8Array, E, R>) =>
  Effect.map(Stream.runCollect(body), (chunks) => {
    const data = new Uint8Array(
      chunks.reduce((total, chunk) => total + chunk.byteLength, 0),
    );
    let offset = 0;
    for (const chunk of chunks) {
      data.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return data;
  });

export const readFileContent = <E, R, Invalid>({
  body,
  mediaType,
  fileName,
  maxCharacters,
  invalid,
}: {
  readonly body: Stream.Stream<Uint8Array, E, R>;
  readonly mediaType: string;
  readonly fileName?: string | undefined;
  readonly maxCharacters: number;
  readonly invalid: (reason: "empty" | "signature") => Invalid;
}) =>
  Effect.gen(function* () {
    if (isAttachmentMediaType(mediaType)) {
      const bytes = yield* collectFileBytes(body);
      if (bytes.length === 0) return yield* Effect.fail(invalid("empty"));
      const data = yield* Schema.decodeEffect(attachmentBytes[mediaType])(
        bytes,
      ).pipe(Effect.mapError(() => invalid("signature")));
      return { kind: "attachment", mediaType, data, fileName } as const;
    }

    const output = yield* body.pipe(Stream.decodeText(), Stream.mkString);
    const text = output.replace(/\r\n?/g, "\n").trim();
    if (!text) return yield* Effect.fail(invalid("empty"));
    const bytes = utf8.encode(text);
    let byteEnd = Math.min(bytes.length, MAX_FILE_TEXT_BYTES);
    while (byteEnd > 0 && (bytes[byteEnd] & 0xc0) === 0x80) byteEnd -= 1;
    const bounded =
      byteEnd === bytes.length
        ? text
        : new TextDecoder().decode(bytes.subarray(0, byteEnd));
    let end = Math.min(bounded.length, maxCharacters);
    const finalCodeUnit = bounded.charCodeAt(end - 1);
    if (finalCodeUnit >= 0xd800 && finalCodeUnit <= 0xdbff) end -= 1;
    return {
      kind: "text",
      content: bounded.slice(0, end),
      truncated: byteEnd < bytes.length || end < bounded.length,
    } as const;
  });
