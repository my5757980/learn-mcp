import type { OrderCard } from "../../src/screens/order-card";
import { readQuantity } from "../shared/quantity";

// What the order card's delivery form holds and sends. It starts with everything that should still come, so a full
// delivery is one press, and a short one is a number changed.

export type OrderLine = OrderCard["lines"][number];

/** What was typed, by the product's code. */
export type TypedDelivery = Record<string, string>;

/** The lines that something should still come for. */
export function expectedLines(order: OrderCard): OrderLine[] {
  return order.lines.filter((line) => line.expected > 0);
}

/** The form as it opens: everything came. */
export function everythingCame(order: OrderCard): TypedDelivery {
  return Object.fromEntries(expectedLines(order).map((line) => [line.code, String(line.expected)]));
}

/** The form read back: the lines to send, and what is wrong, by the product's code. */
export interface ReadDelivery {
  lines: { product: string; quantity: number }[];
  errors: Record<string, string>;
}

/** Reads the form. A product that didn't come has nothing typed, or 0, and is left out. */
export function readDelivery(order: OrderCard, typed: TypedDelivery): ReadDelivery {
  const lines: ReadDelivery["lines"] = [];
  const errors: Record<string, string> = {};
  for (const line of expectedLines(order)) {
    const read = readQuantity(typed[line.code] ?? "", line.unit, line.expected);
    if (!read.ok) errors[line.code] = read.error;
    else if (read.quantity > 0) lines.push({ product: line.code, quantity: read.quantity });
  }
  return { lines, errors };
}
