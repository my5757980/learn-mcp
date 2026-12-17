// The CSV parser for bulk_import_orders (specs/step-12-queues/research.md R4; contracts/mcp-tools.md).
//
// One row per line, so every row number is the line a spreadsheet shows the admin. A value never
// spans lines: order rows don't need line breaks, and a quote left open on its line makes that row a
// `quote` problem instead of swallowing the rows after it. The parser only splits values; the order
// rules (src/imports/rows.ts) are checked in the background, row by row.

import { type ImportRow, MAX_VALUE_LENGTH } from "./message";

/** The most data rows one import takes. */
export const MAX_ROWS = 1_000;

/** The header's columns, as a row carries them. */
const COLUMNS = ["order_date", "customer_id", "product_code", "quantity"] as const;
type Column = (typeof COLUMNS)[number];

/** The rows, or the refusal that says what to fix. Nothing is recorded for a refused CSV. */
export type ParsedCsv = { ok: true; rows: ImportRow[] } | { ok: false; refusal: string };

/** A byte-order mark, which some spreadsheets put before the first line. */
const BYTE_ORDER_MARK = 0xfeff;

/** Control characters, removed from the first line before it is quoted back. */
const CONTROL_CHARACTERS = /\p{Cc}/gu;

/** The longest valid value: a product code. A longer value can't be imported in any column. */
const LONGEST_VALID_VALUE = 32;

export const NO_ROWS = "The CSV has a header but no rows. Add one row per order under it.";

/** The refusal for a first line that doesn't name the four columns. */
function headerRefusal(firstLine: string): string {
  // Characters, not UTF-16 units, so a character outside the basic plane is never cut in half.
  const shown = Array.from(firstLine.replace(CONTROL_CHARACTERS, "")).slice(0, 100).join("");
  return (
    "The CSV's first line must name the four columns order_date, customer_id, product_code and quantity, once each, " +
    `in any order. Its first line is: \`${shown}\``
  );
}

function tooManyRows(count: number): string {
  return `The CSV has ${count.toLocaleString("en-US")} rows; one import takes at most ${MAX_ROWS.toLocaleString("en-US")}. Split the file and import each part.`;
}

/**
 * The CSV's lines, whichever line ending the file has. Step 20 prices an import by the same lines
 * (src/billing/credits.ts), so no file can hold more rows than it pays for.
 */
export function csvLines(csv: string): string[] {
  const text = csv.charCodeAt(0) === BYTE_ORDER_MARK ? csv.slice(1) : csv;
  return text.split(/\r\n|\n|\r/);
}

/** Splits the CSV into rows, or refuses it. */
export function parseOrdersCsv(csv: string): ParsedCsv {
  const lines = csvLines(csv);
  const isBlank = (line: string) => line.trim() === "";

  const headerIndex = lines.findIndex((line) => !isBlank(line));
  const header = headerIndex === -1 ? undefined : readHeader(lines[headerIndex]);
  if (header === undefined) return { ok: false, refusal: headerRefusal(headerIndex === -1 ? "" : lines[headerIndex]) };

  // The rows are counted before any is split, so an oversized file is refused cheaply.
  const rowIndexes: number[] = [];
  for (let index = headerIndex + 1; index < lines.length; index += 1) {
    if (!isBlank(lines[index])) rowIndexes.push(index);
  }
  if (rowIndexes.length === 0) return { ok: false, refusal: NO_ROWS };
  if (rowIndexes.length > MAX_ROWS) return { ok: false, refusal: tooManyRows(rowIndexes.length) };

  // A line's number is its index plus one: the file's first line is line 1.
  return { ok: true, rows: rowIndexes.map((index) => readRow(lines[index], index + 1, header)) };
}

/** Where each column is in a row, or undefined when the header doesn't name all four once each. */
function readHeader(line: string): Record<Column, number> | undefined {
  const names = splitValues(line)?.map((name) => name.toLowerCase());
  if (names === undefined || names.length !== COLUMNS.length) return undefined;
  const positions = {} as Record<Column, number>;
  for (const column of COLUMNS) {
    const position = names.indexOf(column);
    if (position === -1 || names.lastIndexOf(column) !== position) return undefined;
    positions[column] = position;
  }
  return positions;
}

/** One line as a row: its four values in the columns' order, or the problem that stops it. */
function readRow(line: string, row: number, columns: Record<Column, number>): ImportRow {
  const values = splitValues(line);
  if (values === undefined) return { row, problem: "quote", detail: "has a quote that isn't closed" };
  if (values.length !== COLUMNS.length) {
    const count = values.length.toLocaleString("en-US");
    return {
      row,
      problem: "values",
      detail: `has ${count} value${values.length === 1 ? "" : "s"}; a row needs 4: order_date, customer_id, product_code and quantity`,
    };
  }
  // The length, never the text: the value could be anything, and it isn't needed to fix the row.
  const long = values.find((value) => value.length > MAX_VALUE_LENGTH);
  if (long !== undefined) {
    return {
      row,
      problem: "long",
      detail: `has a value of ${long.length.toLocaleString("en-US")} characters; no value can be longer than ${LONGEST_VALID_VALUE}`,
    };
  }
  return {
    row,
    order_date: values[columns.order_date],
    customer_id: values[columns.customer_id],
    product_code: values[columns.product_code],
    quantity: values[columns.quantity],
  };
}

/**
 * A line's values, split on commas, each with the spaces around it removed. A value in double
 * quotes may hold commas, and "" inside it is one quote. Text after a closing quote, up to the next
 * comma, is kept, as spreadsheets do. Undefined when a quote isn't closed on the line.
 */
function splitValues(line: string): string[] | undefined {
  const values: string[] = [];
  let at = 0;
  for (;;) {
    while (line[at] === " " || line[at] === "\t") at += 1;
    let value = "";
    if (line[at] === '"') {
      at += 1;
      for (;;) {
        if (at >= line.length) return undefined;
        if (line[at] === '"') {
          if (line[at + 1] !== '"') break;
          value += '"';
          at += 2;
        } else {
          value += line[at];
          at += 1;
        }
      }
      at += 1;
    }
    const comma = line.indexOf(",", at);
    value += comma === -1 ? line.slice(at) : line.slice(at, comma);
    values.push(value.trim());
    if (comma === -1) return values;
    at = comma + 1;
  }
}
