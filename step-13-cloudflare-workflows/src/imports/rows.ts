// create_order's rules for one imported row, and every reason a row can fail with
// (specs/step-12-queues/data-model.md, reason codes).
//
// The limits and the words come from src/shared/order-rules.ts, which create_order and the order form
// share, so an import accepts exactly the orders create_order would. Today is given, so a batch checks
// every row against the same day and the tests never depend on the clock.

import {
  CUSTOMER_ERROR,
  DATE_ERROR,
  MAX_CUSTOMER_ID,
  MAX_QUANTITY,
  PRODUCT_CODE_PATTERN,
  PRODUCT_ERROR,
  QUANTITY_ERROR,
  isRealDate,
} from "../shared/order-rules";
import type { OrderRow } from "./message";
import { MAX_TRIES } from "./queue-names";

/** Why a row failed, as import_rows stores it. Migration 0016 allows exactly these. */
export type ReasonCode =
  | "values"
  | "quote"
  | "long"
  | "order_date"
  | "future_date"
  | "customer_id"
  | "product_code"
  | "quantity"
  | "unknown_customer"
  | "unknown_product"
  | "stopped"
  | "gave_up";

/** A row's values as an order takes them. */
export interface CheckedOrder {
  order_date: string;
  customer_id: number;
  product_code: string;
  quantity: number;
}

/** A row that passes the rules, or the first rule it breaks. */
export type RowCheck =
  | { ok: true; order: CheckedOrder }
  | { ok: false; code: Extract<ReasonCode, "order_date" | "future_date" | "customer_id" | "product_code" | "quantity">; reason: string };

/** A whole number written with digits only: no sign, point, exponent or spaces. */
const DIGITS = /^\d{1,10}$/;

/**
 * Checks one row against create_order's rules, in the columns' order, and reports the first it
 * breaks. Whether the customer and product are the company's own is checked later, for the whole
 * batch at once (src/imports/store.ts).
 */
export function checkRow(row: OrderRow, today: string): RowCheck {
  if (!isRealDate(row.order_date)) return { ok: false, code: "order_date", reason: DATE_ERROR };
  if (row.order_date > today) {
    return { ok: false, code: "future_date", reason: `order_date ${quoted(row.order_date)} is after today (${today}, UTC)` };
  }
  const customerId = DIGITS.test(row.customer_id) ? Number(row.customer_id) : 0;
  if (customerId < 1 || customerId > MAX_CUSTOMER_ID) return { ok: false, code: "customer_id", reason: CUSTOMER_ERROR };
  if (!PRODUCT_CODE_PATTERN.test(row.product_code)) return { ok: false, code: "product_code", reason: PRODUCT_ERROR };
  const quantity = DIGITS.test(row.quantity) ? Number(row.quantity) : 0;
  if (quantity < 1 || quantity > MAX_QUANTITY) return { ok: false, code: "quantity", reason: QUANTITY_ERROR };
  return { ok: true, order: { order_date: row.order_date, customer_id: customerId, product_code: row.product_code, quantity } };
}

/** Control characters, which a quoted value never keeps. */
const CONTROL_CHARACTERS = /\p{Cc}/gu;

/**
 * A value as a reason quotes it: at most 40 characters, with no control characters (data-model.md).
 * Every value quoted today has passed a rule that keeps it short and plain; this is the second guard.
 */
export function quoted(value: string): string {
  return Array.from(value.replace(CONTROL_CHARACTERS, "")).slice(0, 40).join("");
}

// A customer or product of another company gets the same words as one that exists nowhere, so a
// row can't be used to learn what another company has.

export function unknownCustomer(customerId: number): string {
  return `customer ${quoted(String(customerId))} isn't one of this company's customers`;
}

export function unknownProduct(productCode: string): string {
  return `product ${quoted(productCode)} isn't in this company's catalog`;
}

/** The reason the dead-letter consumer records for every row of a batch it gives up on. */
export const GAVE_UP = `couldn't be imported after ${MAX_TRIES} tries: the database didn't answer. Import this row again.`;
