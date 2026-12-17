// The inputs that several tools share. Each tool takes a strict object of these, so an argument it doesn't have,
// such as a company or a person, is refused instead of silently dropped. Every check has words of its own, written
// for the model: what the field must be, with an example.

import { z } from "zod";
import { MONEY_PATTERN } from "../shared/money";
import { MAX_TEXT, isPlainText, oneLine } from "../shared/text";
import { MAX_QUANTITY, UNITS, UNIT_HINT } from "../shared/units";

/** A line of text: tidied first (src/shared/text.ts), then checked. */
export function textInput(field: string, max: number) {
  const wrong = `${field} must be text of 1 to ${max} characters`;
  return z
    .string({ error: wrong })
    .overwrite(oneLine)
    .min(1, { error: wrong })
    .max(max, { error: wrong })
    .refine(isPlainText, { error: `${field} can't hold control characters` });
}

/** A note or a reason that is kept with what was done. */
export const noteInput = textInput("note", MAX_TEXT.note);

const PRODUCT = "the product's code, such as P-0001, its exact name, or one of its other names";

/** Which product. The server finds it and says which one it was; nothing is guessed. */
export const productInput = z
  .string({ error: `product must be ${PRODUCT}` })
  .overwrite(oneLine)
  .min(1, { error: `product must be ${PRODUCT}` })
  .max(MAX_TEXT.productName, { error: `product must be ${PRODUCT}` })
  .describe("The product: its code, its exact name, or one of its other names.");

const SUPPLIER = 'the supplier\'s number as text, such as "3", or its exact name';

/** Which supplier. */
export const supplierInput = z
  .string({ error: `supplier must be ${SUPPLIER}` })
  .overwrite(oneLine)
  .min(1, { error: `supplier must be ${SUPPLIER}` })
  .max(MAX_TEXT.supplierName, { error: `supplier must be ${SUPPLIER}` })
  .describe('The supplier: its number as text, such as "3", or its exact name.');

/** At most three decimals, which is what the database keeps. The small allowance is for 0.1 + 0.2. */
const threeDecimals = (value: number) => Math.abs(value * 1000 - Math.round(value * 1000)) < 1e-6;

/** A quantity in the product's unit, above zero. Whether it must be a whole number depends on the product. */
export function quantityInput(field = "quantity") {
  const wrong = `${field} must be a number above 0 and at most ${MAX_QUANTITY.toLocaleString("en-US")}`;
  return z
    .number({ error: wrong })
    .positive({ error: wrong })
    .max(MAX_QUANTITY, { error: wrong })
    .refine(threeDecimals, { error: `${field} takes at most three decimals` });
}

/** A quantity that may be zero: what a count found, or a level. */
export function zeroOrMoreInput(field: string) {
  const wrong = `${field} must be a number from 0 to ${MAX_QUANTITY.toLocaleString("en-US")}`;
  return z
    .number({ error: wrong })
    .min(0, { error: wrong })
    .max(MAX_QUANTITY, { error: wrong })
    .refine(threeDecimals, { error: `${field} takes at most three decimals` });
}

/** An amount of money, as text, so that no digit is lost on the way. Zero is allowed. */
export function amountInput(field: string) {
  const wrong = `${field} must be an amount as text, up to 10 digits and 2 decimals, such as "1250" or "99.50"`;
  return z.string({ error: wrong }).regex(MONEY_PATTERN, { error: wrong });
}

/** A price for one unit: an amount above zero. */
export function priceInput(field: string) {
  return amountInput(field).refine((amount) => /[1-9]/.test(amount), { error: `${field} must be above 0` });
}

export const unitInput = z.enum(UNITS, { error: `unit must be one of ${UNITS.join(", ")}` }).describe(UNIT_HINT);

const ORDER_NUMBER = "order_number must be the order's number, a whole number such as 12";

/** Which purchase order. They count from 1 in each company. */
export const orderNumberInput = z
  .int({ error: ORDER_NUMBER })
  .min(1, { error: ORDER_NUMBER })
  .max(2_000_000_000, { error: ORDER_NUMBER })
  .describe("The purchase order's number, such as 12.");

/** A day, as YYYY-MM-DD. */
export function dayInput(field: string) {
  return z.iso.date({ error: `${field} must be a day as YYYY-MM-DD, such as 2027-01-31` });
}

/** The marker of the next page, exactly as the last answer gave it. */
export const cursorInput = z
  .string({ error: "cursor must be next_cursor from the previous answer, unchanged" })
  .min(1, { error: "cursor must be next_cursor from the previous answer, unchanged" })
  .max(1000, { error: "cursor must be next_cursor from the previous answer, unchanged" })
  .describe("To see the next page: next_cursor from the previous answer, unchanged. Leave it out to start.");

const NOT_AN_EMAIL = "email must be an email address, such as sara@example.com";

/**
 * An email address, trimmed and lowercased first, so " Sara@Example.COM " and "sara@example.com" are the same
 * person. Better Auth stores emails lowercased.
 */
export function emailInput(description: string) {
  return z
    .string({ error: NOT_AN_EMAIL })
    .trim()
    .toLowerCase()
    .max(254, { error: "email must have at most 254 characters" })
    .check(z.email({ error: NOT_AN_EMAIL }))
    .describe(description);
}
