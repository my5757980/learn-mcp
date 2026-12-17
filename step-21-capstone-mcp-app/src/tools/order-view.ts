// The answer of the six tools that make, show or move a purchase order: the order card's data, and the same in words.
// So the card looks the same whichever tool opened it, and the model always sees where the order stands.

import { env } from "cloudflare:workers";
import { nameOfCompany, namesFor } from "../auth/names";
import { type Order, readOrder } from "../inventory/orders";
import { orderMessage, whatsappLink } from "../inventory/whatsapp";
import type { OrderCard } from "../screens/order-card";
import { type Currency, formatMoney } from "../shared/money";
import { ORDER_STATUS_WORDS, allowedActions } from "../shared/order-rules";
import { asData } from "../shared/text";
import { formatQuantity, quantityOf } from "../shared/units";
import type { TenantDb } from "../tenancy/db";
import { readSettings } from "../tenancy/settings";
import type { TenantContext } from "../tenant";
import { answer } from "./results";

/** An order as one transaction read it. */
export interface OrderSnapshot {
  order: Order;
  currency: Currency;
}

/** Reads the order for the card, in the transaction that may just have changed it. */
export async function snapshotOf(db: TenantDb, orderNumber: number): Promise<OrderSnapshot> {
  return { order: await readOrder(db, orderNumber), currency: (await readSettings(db)).currency };
}

/** The tool's answer with the card: people's names instead of their IDs, and what this person can do next. */
export async function orderAnswer(ctx: TenantContext, { order, currency }: OrderSnapshot, notices: string[] = []) {
  const toSend = order.status === "approved" || order.status === "sent";
  const [nameOf, company] = await Promise.all([
    namesFor(env.DB, ctx, [order.ordered_by, ...order.history.map((event) => event.by)]),
    toSend ? nameOfCompany(env.DB, ctx) : "",
  ]);
  const message = orderMessage(company, order, currency);
  const view: OrderCard = {
    ...order,
    notices,
    currency,
    ordered_by: nameOf(order.ordered_by),
    history: order.history.map((event) => ({ ...event, by: nameOf(event.by) })),
    can: allowedActions(order.status, ctx.role),
    whatsapp: toSend ? { message, link: whatsappLink(order.supplier.phone, message) } : null,
  };
  return answer(describeOrder(view), view);
}

/** The order in words, for clients that show no card. */
function describeOrder(order: OrderCard): string {
  const { currency } = order;
  const started = order.lines.some((line) => line.received > 0);
  const lines = [
    ...order.notices,
    `Purchase order ${order.number} to ${asData(order.supplier.name)}: ${ORDER_STATUS_WORDS[order.status]}, total ${formatMoney(order.total, currency)}.`,
    ...order.lines.map((line) => {
      const came = started ? `, ${formatQuantity(line.received)} came, ${formatQuantity(line.expected)} still expected` : "";
      return `${line.code} ${asData(line.name)}: ${quantityOf(line.ordered, line.unit)} at ${formatMoney(line.unit_price)} = ${formatMoney(line.line_total, currency)}${came}`;
    }),
  ];
  if (order.note !== null) lines.push(`Note: ${asData(order.note)}`);
  if (order.expected_on !== null && (order.status === "sent" || order.status === "partly_received")) {
    lines.push(`Expected on ${order.expected_on}${order.late ? ", so it is late" : ""}.`);
  }
  lines.push(
    "History:",
    ...order.history.map((event) => {
      const facts = [
        ...(event.delivery_number === null ? [] : [`delivery ${event.delivery_number}`]),
        ...(event.expected_on === null ? [] : [`expected on ${event.expected_on}`]),
        ...(event.note === null ? [] : [asData(event.note)]),
      ];
      return `${event.at.slice(0, 16).replace("T", " ")} ${ORDER_STATUS_WORDS[event.status]}, by ${asData(event.by)}${facts.length === 0 ? "" : `: ${facts.join(", ")}`}`;
    }),
  );
  const next = nextStep(order);
  if (next !== undefined) lines.push(next);
  return lines.join("\n");
}

/** What can happen next, and through which tool. */
function nextStep(order: OrderCard): string | undefined {
  switch (order.status) {
    case "waiting_for_approval":
      return order.can.approve
        ? "Next: the person decides. approve_purchase_order approves it, cancel_purchase_order cancels it."
        : "Next: a manager approves it, or cancels it.";
    case "approved": {
      const link = order.whatsapp?.link;
      const how = link == null ? "with the message in whatsapp.message" : `with this link, which opens their WhatsApp with the message: ${link}`;
      return `Next: the person sends it to the supplier themselves, ${how}. After that, mark_order_sent.`;
    }
    case "sent":
    case "partly_received":
      return `Next: when goods come, receive_delivery with delivery_number ${order.next_delivery}.`;
    default:
      return undefined;
  }
}
