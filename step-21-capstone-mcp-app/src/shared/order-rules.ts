// The rules of a purchase order: where it can stand, and who may move it where. Shared by the server, which
// enforces them (src/inventory/orders.ts), and the order card, which shows only the buttons that would work.

import type { Role } from "../tenant";

/** Where an order can stand. The database checks the same words (db/migrations/0004_purchase_orders.sql). */
export const ORDER_STATUSES = ["waiting_for_approval", "approved", "sent", "partly_received", "received", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** The states in words. */
export const ORDER_STATUS_WORDS: Readonly<Record<OrderStatus, string>> = {
  waiting_for_approval: "waiting for approval",
  approved: "approved, not sent yet",
  sent: "sent, waiting for the goods",
  partly_received: "partly received",
  received: "received",
  cancelled: "cancelled",
};

/** The states of an order that isn't finished: goods may still come. */
export const OPEN_STATUSES = ["waiting_for_approval", "approved", "sent", "partly_received"] as const satisfies readonly OrderStatus[];

/** What can be done to an order, and the states it can be done in. */
export const ORDER_ACTIONS = {
  approve: ["waiting_for_approval"],
  // Also for an order that was sent already, when the supplier gives a new date.
  send: ["approved", "sent", "partly_received"],
  // A supplier sometimes brings the goods before anybody has marked the order as sent.
  receive: ["approved", "sent", "partly_received"],
  cancel: ["waiting_for_approval", "approved", "sent", "partly_received"],
} as const satisfies Record<string, readonly OrderStatus[]>;
export type OrderAction = keyof typeof ORDER_ACTIONS;

/** The actions that commit the company's money or take it back, so only a manager may. */
const MANAGERS_ONLY: ReadonlySet<OrderAction> = new Set(["approve", "cancel"]);

/** Whether the order's state allows the action. */
export function stateAllows(action: OrderAction, status: OrderStatus): boolean {
  return (ORDER_ACTIONS[action] as readonly OrderStatus[]).includes(status);
}

/** What this person may do with an order in this state: what the card shows buttons for. */
export function allowedActions(status: OrderStatus, role: Role): Record<OrderAction, boolean> {
  const may = (action: OrderAction) => stateAllows(action, status) && (role === "manager" || !MANAGERS_ONLY.has(action));
  return { approve: may("approve"), send: may("send"), receive: may("receive"), cancel: may("cancel") };
}

/** The most products on one order. */
export const MAX_ORDER_LINES = 50;
