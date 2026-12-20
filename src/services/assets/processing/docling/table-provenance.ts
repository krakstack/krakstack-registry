import type { DoclingTable } from "./schema.js";

type PageRange = { readonly first: number; readonly last: number };
const normalizeCell = (text: string) => text.replace(/\s+/g, " ").trim();

/** Match only rectangular tables whose exported rows can be verified. */
export const tablePagesByContent = (
  tables: ReadonlyArray<typeof DoclingTable.Type>,
) => {
  const pages = new Map<string, PageRange | null>();
  table: for (const { data, prov = [] } of tables) {
    const cells = [...data.table_cells].sort(
      (left, right) =>
        left.start_row_offset_idx - right.start_row_offset_idx ||
        left.start_col_offset_idx - right.start_col_offset_idx,
    );
    const rows: string[][] = [];
    for (const cell of cells) {
      const row = cell.start_row_offset_idx;
      const column = cell.start_col_offset_idx;
      if (row === rows.length && column === 0) rows.push([]);
      if (
        row !== rows.length - 1 ||
        rows[row].length !== column ||
        cell.end_row_offset_idx !== row + 1 ||
        cell.end_col_offset_idx !== column + 1
      )
        continue table;
      rows[row].push(normalizeCell(cell.text.replaceAll("|", "&#124;")));
    }
    if (!rows.length || rows.some((row) => row.length !== rows[0].length))
      continue;
    const key = JSON.stringify(rows);
    let first = Infinity;
    let last = 0;
    for (const { page_no } of prov) {
      first = Math.min(first, page_no);
      last = Math.max(last, page_no);
    }
    const previous = pages.get(key);
    pages.set(
      key,
      last > 0 &&
        (previous === undefined ||
          (previous?.first === first && previous.last === last))
        ? { first, last }
        : null,
    );
  }
  return pages;
};

const readRow = (line: string | undefined) => {
  const trimmed = line?.trim();
  return trimmed?.startsWith("|") && trimmed.endsWith("|")
    ? trimmed.slice(1, -1).split("|").map(normalizeCell)
    : undefined;
};

export const readMarkdownTable = (
  lines: readonly string[],
  start: number,
  pages: ReadonlyMap<string, PageRange | null>,
) => {
  const header = readRow(lines[start]);
  const divider = readRow(lines[start + 1]);
  if (
    !header ||
    divider?.length !== header.length ||
    !divider.every((cell) => /^:?-+:?$/.test(cell))
  )
    return undefined;
  const rows = [header];
  let end = start + 2;
  for (; end < lines.length; end++) {
    const row = readRow(lines[end]);
    if (row?.length !== header.length) break;
    rows.push(row);
  }
  return { end, pages: pages.get(JSON.stringify(rows)) ?? null };
};
