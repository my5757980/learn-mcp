// What a list can hold, and its columns. The tool, the parser and the database use the same words.

export const IMPORT_KINDS = ["products", "supplier_prices", "stock_count"] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

/** Each kind's columns: the ones it needs, and the ones it may have. */
export const COLUMNS: Readonly<Record<ImportKind, { needed: readonly string[]; optional: readonly string[] }>> = {
  products: {
    needed: ["name", "unit"],
    optional: ["code", "category", "other_names", "reorder_level", "target_level", "supplier", "unit_price", "opening_stock"],
  },
  supplier_prices: { needed: ["product", "unit_price"], optional: [] },
  stock_count: { needed: ["product", "counted"], optional: [] },
};
