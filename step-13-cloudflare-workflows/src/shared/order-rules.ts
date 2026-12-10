// The rules for a new order (research R4). create_order's input schema and the order form both use
// them, so the form can't accept what the tool would refuse. This module imports nothing, so the
// form's bundle gets none of the server's code. src/sales/orders.ts and src/sales/periods.ts
// re-export what moved here from them, so their importers didn't change.

/** A product code, such as P-01: the input schemas and the catalog use the same rule. */
export const PRODUCT_CODE_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

/** The largest customer number, as Postgres stores it (integer). */
export const MAX_CUSTOMER_ID = 2_147_483_647;

/** The most lines one order may have: the rest go in another order. */
export const MAX_LINES = 20;

/** The largest quantity one line may have. */
export const MAX_QUANTITY = 1_000;

/** A YYYY-MM-DD date. The input schemas use the same pattern, then check the calendar too. */
export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * True for a real calendar date written YYYY-MM-DD, from 0001-01-01 to 9999-12-31, so 2026-02-30
 * and 2026-13-01 are refused before Postgres sees them. setUTCFullYear keeps years below 100 as
 * they are, where Date.UTC would read 0050 as 1950.
 */
export function isRealDate(text: string): boolean {
  if (!DATE_PATTERN.test(text)) return false;
  const [year, month, day] = text.split("-").map(Number);
  if (year < 1) return false;
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

// How create_order words each refusal, for the model. The form says the same limits in its own
// words beside each field.
export const CUSTOMER_ERROR = `customer_id must be a customer number, a whole number from 1 to ${MAX_CUSTOMER_ID}`;
export const PRODUCT_ERROR = "product_code must be a product code of 1 to 32 letters, digits, - or _, such as P-01";
export const QUANTITY_ERROR = `quantity must be a whole number from 1 to ${MAX_QUANTITY.toLocaleString("en-US")}`;
export const DATE_ERROR = "order_date must be a real date written YYYY-MM-DD, such as 2026-12-01";
