import { Schema } from "effect";

const DoclingProvenance = Schema.Struct({
  page_no: Schema.Int.check(Schema.isGreaterThan(0)),
}).annotate({ identifier: "DoclingProvenance" });

const DoclingText = Schema.Struct({
  text: Schema.String,
  prov: Schema.optionalKey(Schema.Array(DoclingProvenance)),
}).annotate({ identifier: "DoclingText" });

const CellOffset = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const DoclingTableCell = Schema.Struct({
  text: Schema.String,
  start_row_offset_idx: CellOffset,
  end_row_offset_idx: CellOffset,
  start_col_offset_idx: CellOffset,
  end_col_offset_idx: CellOffset,
}).annotate({ identifier: "DoclingTableCell" });

export const DoclingTable = Schema.Struct({
  prov: Schema.optionalKey(Schema.Array(DoclingProvenance)),
  data: Schema.Struct({
    table_cells: Schema.Array(DoclingTableCell),
  }),
}).annotate({ identifier: "DoclingTable" });

export const DoclingResponse = Schema.fromJsonString(
  Schema.Struct({
    status: Schema.Literal("success"),
    document: Schema.Struct({
      md_content: Schema.NonEmptyString,
      json_content: Schema.Struct({
        texts: Schema.Array(DoclingText),
        tables: Schema.optionalKey(Schema.Array(DoclingTable)),
      }),
    }),
  }).annotate({ identifier: "DoclingConversionResponse" }),
);
