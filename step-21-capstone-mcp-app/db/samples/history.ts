// Turns a sample company (al-noor.ts, gulf-star.ts) into the rows of its tables: the catalog, and eight weeks of a
// shop's life up to `now`.
//
// A sample says what is in stock today and about how much sells in a day. The past is worked out backwards from that,
// so whenever the sample is filled, the same products are low, the same order is late, and the dates are recent. Nothing
// is random: the same sample gives the same quantities every time.

import { type Currency, compareAmounts, formatMoney, orderTotal } from "../../src/shared/money.ts";
import type { OrderStatus } from "../../src/shared/order-rules.ts";
import type { MovementReason } from "../../src/shared/stock-rules.ts";
import type { Unit } from "../../src/shared/units.ts";
import type { Playbook } from "../../src/tenancy/playbook.ts";

/** Who does things in a sample company. */
export type SamplePerson = "manager" | "staff";

/** A supplier. Their number is their place in the list, from 1. */
export interface SampleSupplier {
  name: string;
  /** From a range that Ofcom keeps for films and books, so a message from a demo can't reach anybody. */
  phone?: string;
  deliveryDays?: number;
  minimumOrder?: string;
  paymentDays?: number;
  note?: string;
  /** How many days there were between two orders in the past. Without it, there are only the orders listed. */
  orderEvery?: number;
  retired?: true;
}

export interface SampleProduct {
  code: string;
  name: string;
  unit: Unit;
  category?: string;
  otherNames?: string[];
  reorderLevel?: number;
  targetLevel?: number;
  /** The number of the supplier it is usually bought from. */
  supplier?: number;
  /** What each supplier charges, by their number. */
  prices?: Record<number, string>;
  /** In stock now. */
  inStock: number;
  /** About how much goes in a day. */
  perDay: number;
  /** It is bought in multiples of this. */
  pack?: number;
  /** The last day it sold, in days ago. Yesterday without it. */
  lastSold?: number;
  retired?: true;
}

/** An order of the last two weeks. All days are in days ago; the older orders are worked out (pastOrders). */
export interface SampleOrder {
  supplier: number;
  /** Without a price, it is the supplier's saved one. */
  lines: { product: string; quantity: number; price?: string }[];
  made: number;
  by: SamplePerson;
  note?: string;
  /** When a manager approved it, if it had to wait for that. */
  approved?: number;
  sent?: number;
  /** The day it should come. Below zero is still ahead: -1 is tomorrow. */
  expected?: number;
  /** What came. Without lines, everything that was still expected. */
  deliveries?: { on: number; lines?: { product: string; quantity: number }[]; note?: string }[];
  /** The day the rest should come, as the supplier said after the last delivery. */
  restExpected?: number;
  cancelled?: { on: number; reason: string };
}

/** Something that isn't a sale or a delivery. The quantity is above zero, except for a count, which holds the difference. */
export interface SampleEvent {
  product: string;
  reason: Exclude<MovementReason, "opening" | "sold" | "received">;
  quantity: number;
  on: number;
  by: SamplePerson;
  note?: string;
}

export interface SampleCompany {
  currency: Currency;
  approvalLimit: string;
  /** Its own rules, as its manager would write them down. */
  playbook: Playbook;
  suppliers: SampleSupplier[];
  products: SampleProduct[];
  orders: SampleOrder[];
  events: SampleEvent[];
}

/** The rows of each table, without the company, each table after the ones it points to. */
export interface SampleRows {
  company_settings: { currency: Currency; approval_limit: string }[];
  playbook_lines: { kind: string; position: number; line: string }[];
  categories: { category_number: number; name: string }[];
  suppliers: Record<string, unknown>[];
  products: Record<string, unknown>[];
  product_names: { product_code: string; name: string }[];
  supplier_prices: { supplier_number: number; product_code: string; unit_price: string; since: string }[];
  purchase_orders: { order_number: number; supplier_number: number; note: string | null }[];
  purchase_order_lines: { order_number: number; product_code: string; quantity: number; unit_price: string }[];
  purchase_order_events: OrderEvent[];
  stock_movements: Movement[];
}

interface OrderEvent {
  order_number: number;
  event_number: number;
  status: OrderStatus;
  happened_at: string;
  done_by: string;
  note: string | null;
  delivery_number: number | null;
  expected_on: string | null;
}

export interface Movement {
  product_code: string;
  recorded_at: string;
  recorded_by: string;
  reason: MovementReason;
  quantity: number;
  note: string | null;
  order_number: number | null;
  delivery_number: number | null;
}

/** How many days back the history goes. */
const HISTORY_DAYS = 56;
/** The orders of the last two weeks are listed in the sample itself. */
const LISTED_DAYS = 14;

const IN: readonly MovementReason[] = ["bought", "returned_by_customer"];
/** Sold by weight, volume or length, so half a unit can go. */
const DIVISIBLE: readonly Unit[] = ["kg", "litre", "metre", "yard"];

/** Every row of a sample company, as it would be after eight weeks of use. */
export function sampleRows(sample: SampleCompany, people: Record<SamplePerson, string>, now: Date): SampleRows {
  const at = (daysAgo: number, hour: number, minute = 0) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - daysAgo, hour, minute)).toISOString();
  const categories = [...new Set(sample.products.flatMap((product) => product.category ?? []))];
  const prices = sample.products.flatMap((product) =>
    Object.entries(product.prices ?? {}).map(([supplier, price]) => ({
      supplier_number: Number(supplier),
      product_code: product.code,
      unit_price: price,
      since: at(HISTORY_DAYS, 4),
    })),
  );
  const priceOf = (supplier: number, code: string): string => {
    const saved = prices.find((price) => price.supplier_number === supplier && price.product_code === code);
    if (saved === undefined) throw new Error(`Supplier ${supplier} has no price for ${code}.`);
    return saved.unit_price;
  };

  const rows: SampleRows = {
    company_settings: [{ currency: sample.currency, approval_limit: sample.approvalLimit }],
    playbook_lines: Object.entries(sample.playbook).flatMap(([kind, lines]) => lines.map((line, index) => ({ kind, position: index + 1, line }))),
    categories: categories.map((name, index) => ({ category_number: index + 1, name })),
    suppliers: sample.suppliers.map((supplier, index) => ({
      supplier_number: index + 1,
      name: supplier.name,
      phone: supplier.phone ?? null,
      delivery_days: supplier.deliveryDays ?? null,
      minimum_order: supplier.minimumOrder ?? "0",
      payment_days: supplier.paymentDays ?? 0,
      note: supplier.note ?? null,
      active: supplier.retired !== true,
    })),
    products: sample.products.map((product) => ({
      product_code: product.code,
      name: product.name,
      category_number: product.category === undefined ? null : categories.indexOf(product.category) + 1,
      unit: product.unit,
      reorder_level: product.reorderLevel ?? null,
      target_level: product.targetLevel ?? null,
      usual_supplier: product.supplier ?? null,
      active: product.retired !== true,
    })),
    product_names: sample.products.flatMap((product) => (product.otherNames ?? []).map((name) => ({ product_code: product.code, name }))),
    supplier_prices: prices,
    purchase_orders: [],
    purchase_order_lines: [],
    purchase_order_events: [],
    stock_movements: [],
  };

  const orders = [...pastOrders(sample), ...sample.orders].sort((a, b) => b.made - a.made || a.supplier - b.supplier);
  orders.forEach((order, index) => addOrder(rows, sample, order, index + 1, people, at, priceOf));

  for (const event of sample.events) {
    const sign = event.reason === "count" || IN.includes(event.reason) ? 1 : -1;
    rows.stock_movements.push(movement(event.product, at(event.on, 11), people[event.by], event.reason, sign * event.quantity, event.note));
  }
  sample.products.forEach((product, index) => {
    for (let day = HISTORY_DAYS; day >= 1; day -= 1) {
      const quantity = soldOn(product, day);
      // The day's sales are written down in the evening, one product after another.
      if (quantity > 0) rows.stock_movements.push(movement(product.code, at(day, 15, index), people.staff, "sold", -quantity));
    }
  });

  // What there was at the start is what there is now, less everything that went in or out since.
  for (const product of sample.products) {
    const since = rows.stock_movements.reduce((sum, row) => (row.product_code === product.code ? sum + row.quantity : sum), 0);
    const opening = product.inStock - since;
    if (opening > 0) rows.stock_movements.push(movement(product.code, at(HISTORY_DAYS, 4), people.manager, "opening", opening));
    else if (opening < 0) throw new Error(`${product.code} would have started below zero.`);
  }
  rows.stock_movements.sort((a, b) => a.recorded_at.localeCompare(b.recorded_at));
  return rows;
}

function movement(product: string, at: string, by: string, reason: MovementReason, quantity: number, note?: string): Movement {
  return { product_code: product, recorded_at: at, recorded_by: by, reason, quantity, note: note ?? null, order_number: null, delivery_number: null };
}

/** The regular orders before the last two weeks: each one replaces what was sold since the one before. */
function pastOrders(sample: SampleCompany): SampleOrder[] {
  const orders: SampleOrder[] = [];
  sample.suppliers.forEach(({ orderEvery, deliveryDays = 1 }, index) => {
    if (orderEvery === undefined) return;
    for (let made = HISTORY_DAYS - orderEvery; made > LISTED_DAYS + deliveryDays; made -= orderEvery) {
      const lines = sample.products
        .filter((product) => product.supplier === index + 1)
        .map((product) => {
          let sold = 0;
          for (let day = made + orderEvery; day > made; day -= 1) sold += soldOn(product, day);
          const pack = product.pack ?? 1;
          return { product: product.code, quantity: Math.ceil(sold / pack) * pack };
        })
        .filter((line) => line.quantity > 0);
      if (lines.length === 0) continue;
      const arrives = made - deliveryDays;
      orders.push({ supplier: index + 1, lines, made, by: "staff", approved: made, sent: made, expected: arrives, deliveries: [{ on: arrives }] });
    }
  });
  return orders;
}

/** Writes one order: its lines, everything that happened to it, and the goods that came in. */
function addOrder(
  rows: SampleRows,
  sample: SampleCompany,
  order: SampleOrder,
  number: number,
  people: Record<SamplePerson, string>,
  at: (daysAgo: number, hour: number, minute?: number) => string,
  priceOf: (supplier: number, code: string) => string,
): void {
  const lines = order.lines.map(({ product, quantity, price }) => ({ product, quantity, unit_price: price ?? priceOf(order.supplier, product) }));
  rows.purchase_orders.push({ order_number: number, supplier_number: order.supplier, note: order.note ?? null });
  for (const line of lines) {
    rows.purchase_order_lines.push({ order_number: number, product_code: line.product, quantity: line.quantity, unit_price: line.unit_price });
  }

  let events = 0;
  const add = (status: OrderStatus, when: string, by: SamplePerson, more: { note?: string; delivery?: number; expected?: number } = {}) => {
    events += 1;
    rows.purchase_order_events.push({
      order_number: number,
      event_number: events,
      status,
      happened_at: when,
      done_by: people[by],
      note: more.note ?? null,
      delivery_number: more.delivery ?? null,
      expected_on: more.expected === undefined ? null : at(more.expected, 0).slice(0, 10),
    });
  };

  // Why it waits, or doesn't, in the words of createOrder (src/inventory/orders.ts).
  const limit = formatMoney(Number(sample.approvalLimit).toFixed(2), sample.currency);
  const different = order.lines.filter(({ product, price }) => price !== undefined && price !== priceOf(order.supplier, product)).length;
  const reasons = [
    ...(compareAmounts(orderTotal(lines), sample.approvalLimit) > 0 ? [`Above the approval limit of ${limit}.`] : []),
    ...(different === 0 ? [] : [`${different === 1 ? "1 price isn't" : `${different} prices aren't`} the supplier's saved one.`]),
  ];
  if (reasons.length > 0) add("waiting_for_approval", at(order.made, 5, 30), order.by, { note: reasons.join(" ") });
  else add("approved", at(order.made, 5, 30), order.by, { note: `Within the approval limit of ${limit}, at the saved prices.` });

  if (order.cancelled !== undefined) add("cancelled", at(order.cancelled.on, 7), "manager", { note: order.cancelled.reason });
  if (reasons.length > 0 && order.approved !== undefined) add("approved", at(order.approved, 6, 15), "manager");
  if (order.sent !== undefined) add("sent", at(order.sent, 6, 45), order.by, order.expected === undefined ? {} : { expected: order.expected });

  const left = new Map(lines.map((line) => [line.product, line.quantity]));
  order.deliveries?.forEach((delivery, index) => {
    const came = delivery.lines ?? [...left].map(([product, quantity]) => ({ product, quantity })).filter((line) => line.quantity > 0);
    for (const line of came) {
      left.set(line.product, (left.get(line.product) ?? 0) - line.quantity);
      rows.stock_movements.push({
        ...movement(line.product, at(delivery.on, 9), people.staff, "received", line.quantity, delivery.note),
        order_number: number,
        delivery_number: index + 1,
      });
    }
    const finished = [...left.values()].every((quantity) => quantity === 0);
    add(finished ? "received" : "partly_received", at(delivery.on, 9), "staff", { delivery: index + 1, ...(delivery.note === undefined ? {} : { note: delivery.note }) });
  });
  if (order.restExpected !== undefined) {
    add("partly_received", at(order.deliveries?.at(-1)?.on ?? order.made, 9, 30), "staff", { expected: order.restExpected });
  }
}

/** How much of a product went out on one day: about `perDay`, a little more or less from day to day. */
function soldOn(product: SampleProduct, daysAgo: number): number {
  if (product.perDay === 0 || daysAgo < (product.lastSold ?? 1)) return 0;
  const step = DIVISIBLE.includes(product.unit) ? 0.5 : 1;
  const about = product.perDay * (0.5 + steady(`${product.code} ${daysAgo}`));
  // Rounded up or down so that it comes out right over time: 0.3 a day is one on about three days in ten.
  return step * Math.floor(about / step + steady(`${daysAgo} ${product.code}`));
}

/** A number from 0 up to 1 that looks random, and is always the same for the same text. */
function steady(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  hash = Math.imul(hash ^ (hash >>> 12), 0x297a2d39);
  return ((hash ^ (hash >>> 15)) >>> 0) / 2 ** 32;
}
