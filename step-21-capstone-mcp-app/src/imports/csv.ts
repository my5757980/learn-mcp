// Reading a list that somebody gave: a CSV file, cells pasted from a spreadsheet, or what the model wrote down from a
// photo. One row is one line, so each is reported under the number that a spreadsheet shows for it. A quote that is
// left open spoils its own line, and not the rest of the list.

import { Refusal } from "../refusal";
import { asData } from "../shared/text";
import { COLUMNS, type ImportKind } from "./kinds";

/** The most rows that one import takes. */
export const MAX_ROWS = 1_000;
/** The longest list, in characters. */
export const MAX_CSV_LENGTH = 200_000;
/** The longest first line, and the longest row. The database checks the same numbers (db/migrations/0007_imports.sql). */
const MAX_HEADER_LENGTH = 500;
const MAX_ROW_LENGTH = 2_000;

/** One row as it was given, under its line number. */
export interface GivenRow {
  line: number;
  given: string;
}

/** How the lines of a list are cut: at which character, and what each value is. */
export interface Layout {
  separator: string;
  columns: string[];
}

/** A row's values by column, without the empty ones, or what is wrong with the line. */
export type Cells = { cells: Record<string, string>; problem?: never } | { problem: string; cells?: never };

/** Control characters, except tabs and line ends. No list needs them, and Postgres can't keep all of them. */
const NOT_TEXT = /[^\P{Cc}\t\n\r]/u;

/** Cuts the list into its first line and its rows, or refuses it. Empty lines are skipped, and still counted. */
export function readList(kind: ImportKind, csv: string): { header: string; layout: Layout; rows: GivenRow[] } {
  if (NOT_TEXT.test(csv)) throw new Refusal("The list holds control characters. Send it as plain text. Nothing was changed.");
  // Some spreadsheets begin a file with a byte-order mark.
  const lines = csv.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/);
  const first = lines.findIndex((line) => line.trim() !== "");
  const header = lines[first] ?? "";
  const layout = readHeader(kind, header);
  const rows = lines
    .map((given, index) => ({ line: index + 1, given }))
    .slice(first + 1)
    .filter((row) => row.given.trim() !== "");
  if (rows.length === 0) throw new Refusal("The list has column names and no rows. Nothing was changed.");
  if (rows.length > MAX_ROWS) {
    throw new Refusal(
      `The list has ${rows.length.toLocaleString("en-US")} rows, and one import takes at most ${MAX_ROWS.toLocaleString("en-US")}. ` +
        "Split it and import each part. Nothing was changed.",
    );
  }
  return { header, layout, rows };
}

/** What the first line says about the others, or a refusal that says what it must be. */
export function readHeader(kind: ImportKind, header: string): Layout {
  // Cells pasted from a spreadsheet have tabs between them, and some countries' spreadsheets save semicolons.
  const separator = ["\t", ";", ","].find((character) => header.includes(character)) ?? ",";
  const columns = withoutEmptyEnd(splitLine(header, separator) ?? []).map((name) => name.toLowerCase().replace(/[\s-]+/g, "_"));
  const { needed, optional } = COLUMNS[kind];
  const known = new Set([...needed, ...optional]);
  const good =
    header.length <= MAX_HEADER_LENGTH &&
    columns.every((name, index) => known.has(name) && columns.indexOf(name) === index) &&
    needed.every((name) => columns.includes(name));
  if (good) return { separator, columns };
  throw new Refusal(
    `The first line must name the columns, each once. A list of ${kind} needs ${needed.join(" and ")}` +
      `${optional.length === 0 ? "" : `, and can have ${optional.join(", ")}`}. The first line here is ` +
      `${asData(header.slice(0, 200))}. Nothing was changed.`,
  );
}

/** Cuts one row into its values. */
export function readCells({ separator, columns }: Layout, given: string): Cells {
  if (given.length > MAX_ROW_LENGTH) return { problem: `The row is longer than ${MAX_ROW_LENGTH.toLocaleString("en-US")} characters.` };
  const values = splitLine(given, separator);
  if (values === undefined) return { problem: "The row has a quote that isn't closed." };
  // Spreadsheets like to add empty cells at the end.
  while (values.length > columns.length && values.at(-1) === "") values.pop();
  if (values.length !== columns.length) {
    return {
      problem:
        `The row has ${values.length} ${values.length === 1 ? "value" : "values"} for ${columns.length} columns. ` +
        "A value that holds the separator needs double quotes around it.",
    };
  }
  return { cells: Object.fromEntries(columns.map((name, index) => [name, values[index]!]).filter(([, value]) => value !== "")) };
}

/**
 * A line's values, each without the spaces around it. A value in double quotes may hold the separator, and "" in it is
 * one quote. Undefined when a quote isn't closed.
 */
function splitLine(line: string, separator: string): string[] | undefined {
  const values: string[] = [];
  let at = 0;
  for (;;) {
    while (line[at] === " ") at += 1;
    let value = "";
    if (line[at] === '"') {
      for (at += 1; ; at += 1) {
        if (at >= line.length) return undefined;
        if (line[at] === '"') {
          if (line[at + 1] !== '"') break;
          at += 1;
        }
        value += line[at];
      }
      at += 1;
    }
    const end = line.indexOf(separator, at);
    value += end === -1 ? line.slice(at) : line.slice(at, end);
    values.push(value.trim());
    if (end === -1) return values;
    at = end + 1;
  }
}

function withoutEmptyEnd(values: string[]): string[] {
  const last = values.findLastIndex((value) => value !== "");
  return values.slice(0, last + 1);
}
