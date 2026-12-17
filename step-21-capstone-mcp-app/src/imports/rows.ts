// What a row of a list says, checked by the same rules as a single call: a product as add_product takes it, a count as
// record_stock_count does, a price as set_supplier_prices does. A row that breaks one is reported with the rule's own
// words.

import { z } from "zod";
import { countInput, newProductInput, priceInput, productInput } from "../tools/inputs";
import { type Layout, readCells } from "./csv";
import type { ImportKind } from "./kinds";

/** What a row says, or why it can't be used. */
export type Read<T> = { value: T; problem?: never } | { problem: string; value?: never };

const priceRow = z.strictObject({ product: productInput, unit_price: priceInput("unit_price") });

/** A number as people write one: 1250, 1,250 or, in lakhs, 1,06,400. */
const WITH_COMMAS = /^\d{1,3}(,\d{2,3})*,\d{3}(\.\d+)?$/;
const withoutCommas = (text: string) => (WITH_COMMAS.test(text) ? text.replaceAll(",", "") : text);

/** The number, or the text as it is, which the field's own check then refuses. */
function numberIn(text: string): number | string {
  const plain = withoutCommas(text);
  return /^\d+(\.\d+)?$/.test(plain) ? Number(plain) : text;
}

/** Cells are text. These come to something else, or may be written in more than one way. */
const CELLS: Readonly<Record<string, (text: string) => unknown>> = {
  unit: (text) => text.toLowerCase(),
  other_names: (text) => text.split(/[;|]/).map((name) => name.trim()).filter((name) => name !== ""),
  reorder_level: numberIn,
  target_level: numberIn,
  opening_stock: numberIn,
  counted: numberIn,
  unit_price: withoutCommas,
};

function readRow<S extends z.ZodType>(schema: S, layout: Layout, given: string): Read<z.infer<S>> {
  const { cells, problem } = readCells(layout, given);
  if (problem !== undefined) return { problem };
  const row = Object.fromEntries(Object.entries(cells).map(([column, text]) => [column, CELLS[column]?.(text) ?? text]));
  const { success, data, error } = schema.safeParse(row);
  return success ? { value: data } : { problem: error.issues[0]!.message };
}

export const readProductRow = (layout: Layout, given: string) => readRow(newProductInput, layout, given);
export const readPriceRow = (layout: Layout, given: string) => readRow(priceRow, layout, given);
export const readCountRow = (layout: Layout, given: string) => readRow(countInput, layout, given);

/** Why the row can't be used, as far as the list alone shows it. The rest is seen when its turn comes. */
export function problemWith(kind: ImportKind, layout: Layout, given: string): string | undefined {
  const read = { products: readProductRow, supplier_prices: readPriceRow, stock_count: readCountRow }[kind];
  return read(layout, given).problem;
}
