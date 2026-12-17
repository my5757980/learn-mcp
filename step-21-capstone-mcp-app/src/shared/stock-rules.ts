// Why stock moves, and what its level means. Shared by the server and the screens.

/** The reasons a person may give with record_stock_movements. Goods that come in are above zero, the rest below. */
export const REASONS_IN = ["bought", "returned_by_customer"] as const;
export const REASONS_OUT = ["sold", "used", "damaged", "lost", "returned_to_supplier"] as const;

/** Every reason the ledger holds. The database checks the same words (db/migrations/0005_stock.sql). */
export const MOVEMENT_REASONS = ["opening", ...REASONS_IN, ...REASONS_OUT, "received", "count"] as const;
export type MovementReason = (typeof MOVEMENT_REASONS)[number];

/** Whether goods come in for this reason. A count isn't in or out: it holds the difference it found. */
export function comesIn(reason: (typeof REASONS_IN)[number] | (typeof REASONS_OUT)[number]): boolean {
  return (REASONS_IN as readonly string[]).includes(reason);
}

/** The reasons in words, as histories and screens show them. */
export const REASON_WORDS: Readonly<Record<MovementReason, string>> = {
  opening: "opening stock",
  bought: "bought without an order",
  returned_by_customer: "returned by a customer",
  sold: "sold",
  used: "used",
  damaged: "damaged",
  lost: "lost",
  returned_to_supplier: "returned to the supplier",
  received: "received against an order",
  count: "counted",
};

/** A product's level: none left, at or below its reorder level, or enough. The view stock_levels works it out. */
export const STOCK_STATUSES = ["out", "low", "ok"] as const;
export type StockStatus = (typeof STOCK_STATUSES)[number];

/** The levels in words. */
export const STOCK_WORDS: Readonly<Record<StockStatus, string>> = { out: "out of stock", low: "low", ok: "in stock" };
