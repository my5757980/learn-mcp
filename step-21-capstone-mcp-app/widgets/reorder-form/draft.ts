import type { ReorderForm } from "../../src/screens/reorder-form";
import { MONEY_PATTERN, compareAmounts, formatMoney, orderTotal } from "../../src/shared/money";
import { readQuantity } from "../shared/quantity";

// What the reorder form holds, and what it sends. Each supplier on it becomes one order. The total is worked out with
// the server's own arithmetic (src/shared/money.ts), so what the form shows is what the order says.

export type Group = ReorderForm["groups"][number];
export type FormLine = Group["lines"][number];

/** What was typed, by the product's code. A product is on the form once, so the code is enough. */
export interface Draft {
  quantities: Record<string, string>;
  /** Only for products that the supplier has no saved price for. */
  prices: Record<string, string>;
}

/** The form as it opens: the suggested quantities. */
export function startDraft(form: ReorderForm): Draft {
  const lines = form.groups.flatMap((group) => group.lines);
  const suggested = lines.map((line) => [line.code, line.suggested === null || line.suggested <= 0 ? "" : String(line.suggested)]);
  return { quantities: Object.fromEntries(suggested), prices: {} };
}

/** One supplier's part of the form read back, in the shape create_purchase_order takes. */
export interface ReadGroup {
  lines: { product: string; quantity: number; unit_price?: string }[];
  /** What the readable lines come to. */
  total: string;
  quantityErrors: Record<string, string>;
  priceErrors: Record<string, string>;
}

/** Reads one supplier's part of the form. A product with no quantity is left out of the order. */
export function readGroup(group: Group, draft: Draft): ReadGroup {
  const read: ReadGroup = { lines: [], total: "0.00", quantityErrors: {}, priceErrors: {} };
  const priced: { quantity: number; unit_price: string }[] = [];
  for (const line of group.lines) {
    const typed = readQuantity(draft.quantities[line.code] ?? "", line.unit);
    if (!typed.ok) {
      read.quantityErrors[line.code] = typed.error;
      continue;
    }
    if (typed.quantity === 0) continue;
    if (line.unit_price !== null) {
      read.lines.push({ product: line.code, quantity: typed.quantity });
      priced.push({ quantity: typed.quantity, unit_price: line.unit_price });
      continue;
    }
    const price = (draft.prices[line.code] ?? "").trim().replaceAll(",", "");
    if (!MONEY_PATTERN.test(price) || !/[1-9]/.test(price)) {
      read.priceErrors[line.code] = "Type the price for one, such as 1250.50.";
      continue;
    }
    read.lines.push({ product: line.code, quantity: typed.quantity, unit_price: price });
    priced.push({ quantity: typed.quantity, unit_price: price });
  }
  read.total = orderTotal(priced);
  return read;
}

/** Whether one supplier's part can be sent: something is ordered, and nothing on it is wrong. */
export function isReady(read: ReadGroup): boolean {
  return read.lines.length > 0 && Object.keys(read.quantityErrors).length === 0 && Object.keys(read.priceErrors).length === 0;
}

/** What the person should know before they make this order. The server decides about the approval. */
export function remarks(form: ReorderForm, group: Group, read: ReadGroup): string[] {
  if (read.lines.length === 0) return ["Nothing is ordered yet."];
  const { currency, approval_limit } = form;
  const found: string[] = [];
  if (compareAmounts(read.total, group.supplier.minimum_order) < 0) {
    found.push(`Below the smallest order they accept, ${formatMoney(group.supplier.minimum_order, currency)}.`);
  }
  if (compareAmounts(read.total, approval_limit) > 0) {
    found.push(`Above the approval limit of ${formatMoney(approval_limit, currency)}, so a manager approves it first.`);
  } else if (read.lines.some((line) => line.unit_price !== undefined)) {
    found.push("It has a price that isn't saved, so a manager approves it first.");
  }
  return found;
}
