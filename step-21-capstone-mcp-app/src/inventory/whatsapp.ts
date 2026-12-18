// The message that takes an order to its supplier. The server sends nothing: it writes the message and a wa.me link
// that opens the person's own WhatsApp with it. They read it, change it if they like, and send it themselves.

import { formatMoney } from "../shared/money";
import { quantityOf } from "../shared/units";
import type { Order } from "./orders";

/**
 * The order as a message: who to, what, how much, at which price. Names are written plainly here, for a person to read.
 * The first line names both sides, so that nobody, a model included, takes the shop's name for a wrong supplier's.
 */
export function orderMessage(company: string, order: Pick<Order, "number" | "supplier" | "lines" | "total">, currency: string): string {
  return [
    `Purchase order ${order.number} from ${company} to ${order.supplier.name}`,
    "",
    ...order.lines.map(
      (line, index) => `${index + 1}. ${line.name}: ${quantityOf(line.ordered, line.unit)} at ${formatMoney(line.unit_price, currency)}`,
    ),
    "",
    `Total: ${formatMoney(order.total, currency)}`,
    "Please confirm the prices and the delivery day.",
  ].join("\n");
}

/**
 * The longest link to hand out. Much longer ones are cut short on the way on some phones and browsers, and a message
 * that lost its last lines is a wrong order. An Urdu letter takes six characters in a link.
 */
const MAX_LINK = 4000;

/**
 * The link that opens WhatsApp with the message: to the supplier's number, or, without one, to whomever the person
 * picks. Null for a message that is too long for a link, which the person copies instead.
 */
export function whatsappLink(phone: string | null, message: string): string | null {
  const link = `https://wa.me/${phone === null ? "" : phone.slice(1)}?text=${encodeURIComponent(message)}`;
  return link.length <= MAX_LINK ? link : null;
}
