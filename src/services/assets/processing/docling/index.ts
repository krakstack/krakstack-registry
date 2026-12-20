import { Context, Effect, Layer, Redacted, Schema, Stream } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import { boundFileBytes } from "../../../../lib/file-content/index.js";
import type { AssetExtractedChunkSchema } from "../../api.schema.js";
import { DoclingResponse } from "./schema.js";
import { readMarkdownTable, tablePagesByContent } from "./table-provenance.js";
import { AssetProcessing, defaultAssetProcessingLimits } from "../index.js";

const formats: ReadonlyMap<string, string> = new Map([
  ["application/pdf", "pdf"],
  [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "docx",
  ],
  [
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "pptx",
  ],
  ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx"],
  ["text/markdown", "md"],
  ["text/csv", "csv"],
  ["text/vtt", "vtt"],
  ["application/rtf", "rtf"],
  ["text/rtf", "rtf"],
]);

const utf8 = new TextEncoder();
const MAX_CHUNK_CHARACTERS = 4000;
const MAX_DOCLING_RESPONSE_BYTES = 64 * 1024 * 1024;
const decodeResponse = Schema.decodeUnknownEffect(DoclingResponse);
type DoclingDocument = typeof DoclingResponse.Type.document;

const buildChunks = ({ md_content, json_content }: DoclingDocument) => {
  const tablePages = tablePagesByContent(json_content.tables ?? []);
  const linePages = new Map<string, number | null>();
  for (const { text, prov = [] } of json_content.texts) {
    const page = prov[0]?.page_no;
    const singlePage =
      page !== undefined && prov.every(({ page_no }) => page_no === page);
    for (const line of text.split("\n")) {
      const key = line.trim();
      const previous = linePages.get(key);
      if (key)
        linePages.set(
          key,
          singlePage && (previous === undefined || previous === page)
            ? page
            : null,
        );
    }
  }

  const chunks: Array<typeof AssetExtractedChunkSchema.Type> = [];
  const headings: Array<{ level: number; text: string }> = [];
  let content = "";
  let byteStart = 0;
  let byteOffset = 0;
  let firstPage: number | null = null;
  let lastPage: number | null = null;
  let unknownPage = false;
  let fence: string | undefined;
  const flush = () => {
    if (content.trim()) {
      chunks.push({
        ordinal: chunks.length,
        content,
        headingPath: headings
          .map(({ text }) => text)
          .join(" > ")
          .slice(0, 1000),
        byteStart,
        byteEnd: byteOffset,
        firstPage: unknownPage ? null : firstPage,
        lastPage: unknownPage ? null : lastPage,
      });
    }
    content = "";
    firstPage = lastPage = null;
    unknownPage = false;
  };
  const lines = md_content.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let table: ReturnType<typeof readMarkdownTable>;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const trimmed = line.trim();
    const marker = trimmed.match(/^(`{3,}|~{3,})/)?.[1];
    if (marker) {
      if (fence === undefined) fence = marker;
      else if (marker.startsWith(fence) && trimmed === marker)
        fence = undefined;
    }
    if (table && index === table.end) {
      flush();
      table = undefined;
    }
    if (!table && fence === undefined && trimmed.startsWith("|")) {
      table = readMarkdownTable(lines, index, tablePages);
      if (table) flush();
    }
    const heading =
      fence === undefined ? trimmed.match(/^(#{1,6})\s+(.+)$/) : null;
    if (heading) {
      flush();
      const level = heading[1].length;
      while (headings.length && headings[headings.length - 1].level >= level)
        headings.pop();
      headings.push({ level, text: heading[2] });
    }
    const page = linePages.get(heading?.[2] ?? trimmed);
    const range = table
      ? table.pages
      : page == null
        ? null
        : { first: page, last: page };
    for (let start = 0; start < line.length;) {
      let end = Math.min(start + MAX_CHUNK_CHARACTERS, line.length);
      if (end < line.length && /[\uDC00-\uDFFF]/u.test(line[end])) end -= 1;
      const part = line.slice(start, end);
      if (content.length + part.length > MAX_CHUNK_CHARACTERS) flush();
      if (!content) byteStart = byteOffset;
      content += part;
      byteOffset += utf8.encode(part).length;
      if (range) {
        firstPage = Math.min(firstPage ?? range.first, range.first);
        lastPage = Math.max(lastPage ?? range.last, range.last);
      } else if (part.trim()) {
        unknownPage = true;
      }
      start = end;
    }
  }
  flush();
  return chunks;
};

export interface DoclingProcessingOptions {
  readonly baseUrl: URL;
  readonly apiKey?: Redacted.Redacted<string>;
  readonly processorVersion?: number;
}

/** Uses Docling Serve's synchronous multipart conversion endpoint. */
export class DoclingProcessing extends Context.Service<DoclingProcessing>()(
  "@krak-stack/registry/Assets/DoclingProcessing",
  {
    make: (options: DoclingProcessingOptions) =>
      Effect.gen(function* () {
        const http = yield* HttpClient.HttpClient;
        const endpoint = new URL(
          "v1/convert/file",
          `${options.baseUrl.href.replace(/\/+$/, "")}/`,
        );
        const limits = {
          ...defaultAssetProcessingLimits,
          processorVersion: options.processorVersion ?? 1_000_002,
        };
        return AssetProcessing.of({
          limits,
          supports: (mimeType) => formats.has(mimeType),
          extract: Effect.fn("DoclingProcessing.extract")(function* ({
            bytes,
            mimeType,
          }) {
            const extension = formats.get(mimeType);
            if (!extension)
              return yield* Effect.fail("Unsupported Docling file type");
            const form = new FormData();
            form.append(
              "files",
              new Blob([new Uint8Array(bytes)], { type: mimeType }),
              `document.${extension}`,
            );
            form.append("to_formats", "md");
            form.append("to_formats", "json");
            form.append("image_export_mode", "placeholder");
            const request = HttpClientRequest.post(endpoint).pipe(
              HttpClientRequest.bodyFormData(form),
            );
            const { document } = yield* http
              .execute(
                options.apiKey
                  ? HttpClientRequest.setHeader(
                      request,
                      "X-Api-Key",
                      Redacted.value(options.apiKey),
                    )
                  : request,
              )
              .pipe(
                Effect.mapError(
                  () => "Docling conversion could not be reached",
                ),
                Effect.flatMap((response) =>
                  response.status === 200
                    ? boundFileBytes(
                        response.stream,
                        MAX_DOCLING_RESPONSE_BYTES,
                        () => "Docling response exceeded its size limit",
                      ).pipe(
                        Stream.decodeText(),
                        Stream.mkString,
                        Effect.mapError((error) =>
                          typeof error === "string"
                            ? error
                            : "Could not read Docling response",
                        ),
                        Effect.flatMap((body) =>
                          decodeResponse(body).pipe(
                            Effect.mapError(
                              () =>
                                "Docling did not return a complete Markdown document",
                            ),
                          ),
                        ),
                      )
                    : Effect.fail(
                        `Docling conversion failed (HTTP ${response.status})`,
                      ),
                ),
                Effect.timeoutOrElse({
                  duration: "90 seconds",
                  orElse: () => Effect.fail("Docling conversion timed out"),
                }),
              );
            if (utf8.encode(document.md_content).length > limits.maxOutputBytes)
              return yield* Effect.fail(
                "Docling Markdown exceeded the extraction size limit",
              );
            return {
              content: document.md_content,
              chunks: buildChunks(document),
            };
          }),
        });
      }),
  },
) {
  static readonly layerWith = (options: DoclingProcessingOptions) =>
    Layer.effect(AssetProcessing, this.make(options));
}
