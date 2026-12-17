import type { StockTable } from "../../src/screens/stock-table";

// The stock table's calls to show_stock. Each one repeats what was asked first, so the table keeps its search and its
// category while a person looks at what is low or loads more.

export type Level = StockTable["query"]["level"];

/** The arguments for the next page. */
export function nextPage(view: StockTable): Record<string, unknown> {
  return { ...view.query, cursor: view.next_cursor };
}

/** The arguments for the same question at another level, from its first page. */
export function atLevel(view: StockTable, level: Level): Record<string, unknown> {
  return { ...view.query, level };
}

/**
 * The table with the next page under it. Somebody may have recorded stock between the two calls, and then a product
 * can be on both pages: the first one stays.
 */
export function withNextPage(view: StockTable, next: StockTable): StockTable {
  const shown = new Set(view.rows.map((row) => row.code));
  return { ...next, rows: [...view.rows, ...next.rows.filter((row) => !shown.has(row.code))] };
}

/** What the table is about, under its heading: the words, the category and the supplier that were asked for. */
export function describeQuery({ query }: StockTable): string | undefined {
  const parts = [
    query.search === undefined ? undefined : `matching "${query.search}"`,
    query.category === undefined ? undefined : `in ${query.category}`,
    query.supplier === undefined ? undefined : `from supplier ${query.supplier}`,
    query.include_retired ? "with retired products" : undefined,
  ].filter((part) => part !== undefined);
  return parts.length === 0 ? undefined : `Only products ${parts.join(", ")}.`;
}
