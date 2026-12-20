import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { AssetProcessing } from "../index.js";
import { DoclingProcessing } from "./index.js";

const withDocling = (response: Response) =>
  DoclingProcessing.layerWith({
    baseUrl: new URL("https://docling.example/"),
  }).pipe(
    Layer.provide(
      Layer.succeed(
        HttpClient.HttpClient,
        HttpClient.make((request) => {
          expect(request.url).toBe("https://docling.example/v1/convert/file");
          expect(request.method).toBe("POST");
          return Effect.succeed(HttpClientResponse.fromWeb(request, response));
        }),
      ),
    ),
  );

const file = {
  bytes: new TextEncoder().encode("mock PDF"),
  mimeType: "application/pdf",
  fileName: "handbook.pdf",
};

const feeTableMarkdown = [
  "| Plan | Fee |",
  "| :--- | ---: |",
  "| A &#124; B | 20 € |",
].join("\n");

const feeTable = (page: number) => ({
  prov: [{ page_no: page }],
  data: {
    table_cells: [
      ["Plan", "Fee"],
      ["A | B", "20 €"],
    ].flatMap((row, rowIndex) =>
      row.map((text, columnIndex) => ({
        text,
        start_row_offset_idx: rowIndex,
        end_row_offset_idx: rowIndex + 1,
        start_col_offset_idx: columnIndex,
        end_col_offset_idx: columnIndex + 1,
      })),
    ),
  },
});

const withFeeTables = (pages: number[]) =>
  withDocling(
    Response.json({
      status: "success",
      document: {
        md_content: `# Tarifs\n\n${pages.map(() => feeTableMarkdown).join("\n\n")}\n\nUnmatched note`,
        json_content: {
          texts: [],
          tables: pages.map(feeTable),
        },
      },
    }),
  );

describe("Docling processing", () => {
  it.effect(
    "cites a verified table even when the surrounding text has no page metadata",
    () =>
      Effect.gen(function* () {
        const processor = yield* AssetProcessing;
        const { content, chunks } = yield* processor.extract(file);
        const table = chunks.find((chunk) => chunk.content.includes("20 €"));
        expect(table).toMatchObject({
          headingPath: "Tarifs",
          firstPage: 7,
          lastPage: 7,
        });
        const bytes = new TextEncoder().encode(content);
        expect(
          new TextDecoder().decode(
            bytes.subarray(table?.byteStart, table?.byteEnd),
          ),
        ).toBe(table?.content);
      }).pipe(Effect.provide(withFeeTables([7]))),
  );

  it.effect(
    "leaves page numbers blank for identical tables on different pages",
    () =>
      Effect.gen(function* () {
        const processor = yield* AssetProcessing;
        const { chunks } = yield* processor.extract(file);
        const tables = chunks.filter((chunk) => chunk.content.includes("20 €"));
        expect(tables).toHaveLength(2);
        for (const table of tables)
          expect(table).toMatchObject({ firstPage: null, lastPage: null });
      }).pipe(Effect.provide(withFeeTables([7, 9]))),
  );

  it.effect(
    "retains Markdown, indexes resolvable pages, and verifies UTF-8 ranges",
    () =>
      Effect.gen(function* () {
        const processor = yield* AssetProcessing;
        const result = yield* processor.extract(file);
        expect(result.content).toBe(
          "# Frais 🐱\n\nPlan A : 20 €\n\n# Annexe\n\nUnverified",
        );
        expect(result.chunks).toMatchObject([
          { headingPath: "Frais 🐱", firstPage: 3, lastPage: 3 },
          { headingPath: "Annexe", firstPage: null, lastPage: null },
        ]);
        const bytes = new TextEncoder().encode(result.content);
        for (const chunk of result.chunks) {
          expect(
            new TextDecoder().decode(
              bytes.subarray(chunk.byteStart, chunk.byteEnd),
            ),
          ).toBe(chunk.content);
        }
      }).pipe(
        Effect.provide(
          withDocling(
            Response.json({
              status: "success",
              document: {
                md_content:
                  "# Frais 🐱\n\nPlan A : 20 €\n\n# Annexe\n\nUnverified",
                json_content: {
                  texts: [
                    { text: "Frais 🐱", prov: [{ page_no: 3 }] },
                    { text: "Plan A : 20 €", prov: [{ page_no: 3 }] },
                  ],
                },
              },
            }),
          ),
        ),
      ),
  );

  it.effect(
    "rejects partial success rather than indexing a clipped document",
    () =>
      Effect.gen(function* () {
        const processor = yield* AssetProcessing;
        expect(yield* Effect.flip(processor.extract(file))).toContain(
          "complete",
        );
      }).pipe(
        Effect.provide(
          withDocling(
            Response.json({
              status: "partial_success",
              document: { md_content: "Partial", json_content: { texts: [] } },
            }),
          ),
        ),
      ),
  );
});
