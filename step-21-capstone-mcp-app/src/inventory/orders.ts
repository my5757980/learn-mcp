// Purchase orders, from the first draft of one to the goods on the shelf. This is the only file that writes them
// (ARCHITECTURE.md, R7).
//
// An order is never edited. Its lines are written once, and where it stands is the last event in its history. Every
// function that moves an order takes the order's lock, reads that last event, checks that the move is allowed
// (src/shared/order-rules.ts) and adds the next event. So two managers can't both decide, and the history always says
// who did what, when and why. Receiving adds the event and the stock in one transaction: both happen or neither does.

import { Refusal } from "../refusal";
import { compareAmounts, formatMoney, orderTotal } from "../shared/money";
import { ORDER_STATUS_WORDS, type OrderAction, type OrderStatus, stateAllows } from "../shared/order-rules";
import { asData, countOf } from "../shared/text";
import { type Unit, quantityOf } from "../shared/units";
import { type TenantDb, sql } from "../tenancy/db";
import { isAboveLimit, readSettings } from "../tenancy/settings";
import type { TenantContext } from "../tenant";
import { lockNaming, lockOrder } from "./locks";
import { recordReceived } from "./movements";
import { checkQuantity, findActiveProducts, findProducts } from "./products";
import { stockOf } from "./stock";
import { findActiveSupplier, savedPrices } from "./suppliers";

/** Who does it. The company is the transaction's own. */
type Person = Pick<TenantContext, "userId">;

const NEXT_ORDER_NUMBER = sql`SELECT coalesce(max(order_number), 0) + 1 AS number FROM public.purchase_orders WHERE org_id = $1`;

const ADD_ORDER = sql`INSERT INTO public.purchase_orders (org_id, order_number, supplier_number, note) VALUES ($1, $2, $3, $4)`;

const ADD_LINES = sql`
  INSERT INTO public.purchase_order_lines (org_id, order_number, product_code, quantity, unit_price)
  SELECT $1, $2::integer, line.code, line.quantity, line.unit_price
  FROM unnest($3::text[], $4::numeric[], $5::numeric[]) AS line(code, quantity, unit_price)`;

const ADD_EVENT = sql`
  INSERT INTO public.purchase_order_events (org_id, order_number, event_number, status, done_by, note, delivery_number, expected_on)
  VALUES ($1, $2, $3, $4, $5, $6, $7::integer, $8::date)`;

interface NewEvent {
  number: number;
  status: OrderStatus;
  note?: string | undefined;
  delivery?: number | undefined;
  expectedOn?: string | undefined;
}

async function addEvent(db: TenantDb, person: Person, orderNumber: number, event: NewEvent): Promise<void> {
  await db.query(
    ADD_EVENT,
    orderNumber,
    event.number,
    event.status,
    person.userId,
    event.note ?? null,
    event.delivery ?? null,
    event.expectedOn ?? null,
  );
}

/** One product on a new order. Without a price, it is the supplier's saved one. */
export interface NewLine {
  product: string;
  quantity: number;
  unit_price?: string | undefined;
}

/**
 * Makes an order, and returns its number with what the person should know about it. It waits for a manager when its
 * total is above the company's limit, or when a price on it isn't the one the supplier is saved with, so nobody gets
 * under the limit by typing a lower price. Otherwise it is approved as it is made, and its first event says why.
 */
export async function createOrder(
  db: TenantDb,
  person: Person,
  order: { supplier: string; lines: NewLine[]; note?: string | undefined },
): Promise<{ number: number; notices: string[] }> {
  const supplier = await findActiveSupplier(db, order.supplier);
  const products = await findActiveProducts(db, order.lines.map((line) => line.product));
  products.forEach((product, index) => checkQuantity(product, order.lines[index]!.quantity));
  const saved = await savedPrices(db, supplier.number, products.map((product) => product.code));

  const lines = products.map((product, index) => {
    const { quantity, unit_price } = order.lines[index]!;
    const usual = saved.get(product.code);
    return { product, quantity, unit_price: unit_price ?? usual, differs: unit_price !== undefined && (usual === undefined || compareAmounts(unit_price, usual) !== 0) };
  });
  const priced = lines.filter((line): line is typeof line & { unit_price: string } => line.unit_price !== undefined);
  if (priced.length < lines.length) {
    const missing = lines.filter((line) => line.unit_price === undefined).map(({ product }) => `${product.code} ${asData(product.name)}`);
    throw new Refusal(
      `${asData(supplier.name)} has no saved price for ${missing.join(", ")}. Ask the person for the price and give it as unit_price ` +
        "(the order then waits for a manager), or a manager can save it with set_supplier_prices. Nothing was changed.",
    );
  }

  const settings = await readSettings(db);
  const total = orderTotal(priced);
  const different = priced.filter((line) => line.differs).length;
  const reasons = [
    ...(isAboveLimit(total, settings)
      ? [
          /[1-9]/.test(settings.approval_limit)
            ? `Above the approval limit of ${formatMoney(settings.approval_limit, settings.currency)}.`
            : "Every order here needs an approval.",
        ]
      : []),
    ...(different > 0 ? [`${countOf(different, "price isn't", "prices aren't")} the supplier's saved one.`] : []),
  ];

  // Read before the order is there, so that it doesn't count itself.
  const coming = (await stockOf(db, products.map((product) => product.code))).filter((row) => row.on_order > 0);
  const notices = [
    reasons.length > 0 ? `Made. It waits for a manager's approval: ${reasons.join(" ")}` : "Made, and approved at once.",
    ...(compareAmounts(total, supplier.minimum_order) < 0
      ? [`The total is below the smallest order ${asData(supplier.name)} accepts, ${formatMoney(supplier.minimum_order, settings.currency)}.`]
      : []),
    ...(coming.length > 0
      ? [`Already on order before this one: ${coming.map((row) => `${quantityOf(row.on_order, row.unit)} of ${row.code} ${asData(row.name)}`).join(", ")}.`]
      : []),
  ];

  await lockNaming(db, "orders");
  const number = (await db.query<{ number: number }>(NEXT_ORDER_NUMBER))[0]!.number;
  await db.query(ADD_ORDER, number, supplier.number, order.note ?? null);
  await db.query(
    ADD_LINES,
    number,
    priced.map((line) => line.product.code),
    priced.map((line) => line.quantity),
    priced.map((line) => line.unit_price),
  );
  await addEvent(db, person, number, {
    number: 1,
    status: reasons.length > 0 ? "waiting_for_approval" : "approved",
    note: reasons.length > 0 ? reasons.join(" ") : `Within the approval limit of ${formatMoney(settings.approval_limit, settings.currency)}, at the saved prices.`,
  });
  return { number, notices };
}

/** An order as it stands. */
export interface OrderState extends Record<string, unknown> {
  number: number;
  status: OrderStatus;
  event_number: number;
  supplier_number: number;
  total: string;
  line_count: number;
}

const ORDER_STATE = sql`
  SELECT order_number AS number, status, event_number, supplier_number, total::text AS total, line_count
  FROM public.purchase_order_states WHERE org_id = $1 AND order_number = $2`;

/** Where the order stands now, or a refusal when the company has no such order. */
export async function orderState(db: TenantDb, orderNumber: number): Promise<OrderState> {
  const [state] = await db.query<OrderState>(ORDER_STATE, orderNumber);
  if (state === undefined) throw new Refusal(`There is no purchase order ${orderNumber} here. list_purchase_orders shows them.`);
  return state;
}

/** What each action is called in a refusal. */
const ACTION_WORDS: Readonly<Record<OrderAction, string>> = {
  approve: "approved",
  send: "marked as sent",
  receive: "received",
  cancel: "cancelled",
};

/** Refuses an action that the order's state doesn't allow. */
export function checkMove(action: OrderAction, order: { number: number; status: OrderStatus }): void {
  if (stateAllows(action, order.status)) return;
  const because = action !== "approve" && order.status === "waiting_for_approval" ? " A manager approves it first, with approve_purchase_order." : "";
  throw new Refusal(
    `Purchase order ${order.number} is ${ORDER_STATUS_WORDS[order.status]}, so it can't be ${ACTION_WORDS[action]}.${because} Nothing was changed.`,
  );
}

/** Takes the order's lock, then reads where it stands and checks the move. */
async function lockedFor(db: TenantDb, action: OrderAction, orderNumber: number): Promise<OrderState> {
  await lockOrder(db, orderNumber);
  const order = await orderState(db, orderNumber);
  checkMove(action, order);
  return order;
}

/** Approves an order. The tool has checked the role and has the manager's confirmation. */
export async function approveOrder(db: TenantDb, person: Person, orderNumber: number): Promise<void> {
  const order = await lockedFor(db, "approve", orderNumber);
  await addEvent(db, person, orderNumber, { number: order.event_number + 1, status: "approved" });
}

/** Cancels an order. What has arrived stays in stock, and the rest isn't expected any more. */
export async function cancelOrder(db: TenantDb, person: Person, orderNumber: number, reason: string): Promise<void> {
  const order = await lockedFor(db, "cancel", orderNumber);
  await addEvent(db, person, orderNumber, { number: order.event_number + 1, status: "cancelled", note: reason });
}

const DELIVERY_DAYS = sql`SELECT delivery_days FROM public.suppliers WHERE org_id = $1 AND supplier_number = $2`;

/**
 * Records that a person sent the order to the supplier, and when the goods should come: the day given, or today plus
 * the supplier's usual delivery time. For an order that was sent already it records the supplier's new date.
 */
export async function markSent(
  db: TenantDb,
  person: Person,
  orderNumber: number,
  expectedOn: string | undefined,
): Promise<{ newDateOnly: boolean }> {
  const order = await lockedFor(db, "send", orderNumber);
  let day = expectedOn;
  if (order.status === "approved") {
    if (day === undefined) {
      const [supplier] = await db.query<{ delivery_days: number | null }>(DELIVERY_DAYS, order.supplier_number);
      if (supplier?.delivery_days != null) day = dayAfter(supplier.delivery_days);
    }
  } else if (day === undefined) {
    throw new Refusal(
      `Purchase order ${orderNumber} is marked as sent already. To record a new date from the supplier, give expected_on. Nothing was changed.`,
    );
  }
  await addEvent(db, person, orderNumber, {
    number: order.event_number + 1,
    status: order.status === "partly_received" ? "partly_received" : "sent",
    expectedOn: day,
  });
  return { newDateOnly: order.status !== "approved" };
}

/** Today in UTC, plus `days`, as YYYY-MM-DD. */
export function dayAfter(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

/** One line of an order, with what has come and what is still expected. */
export interface OrderLine extends Record<string, unknown> {
  code: string;
  name: string;
  unit: Unit;
  ordered: number;
  unit_price: string;
  line_total: string;
  received: number;
  expected: number;
}

const ORDER_LINES = sql`
  SELECT g.product_code AS code, p.name, p.unit, g.ordered::float8 AS ordered, g.unit_price::text AS unit_price,
         round(g.ordered * g.unit_price, 2)::text AS line_total, g.received::float8 AS received, g.expected::float8 AS expected
  FROM public.purchase_order_progress g
  JOIN public.products p ON p.org_id = g.org_id AND p.product_code = g.product_code
  WHERE g.org_id = $1 AND g.order_number = $2
  ORDER BY lower(p.name), g.product_code`;

const LAST_DELIVERY = sql`
  SELECT coalesce(max(delivery_number), 0)::integer AS number FROM public.purchase_order_events
  WHERE org_id = $1 AND order_number = $2`;

/**
 * Records a delivery against its order, and adds the goods to the stock. A delivery has a number of its own, counted
 * from 1 in each order, and the same number is recorded once, however often it is sent. Without lines it is
 * everything that was still expected. More than expected is refused, so the order and the shelf can't disagree.
 */
export async function receiveDelivery(
  db: TenantDb,
  person: Person,
  orderNumber: number,
  delivery: { number: number; lines?: { product: string; quantity: number }[] | undefined; note?: string | undefined },
): Promise<{ repeated: boolean }> {
  await lockOrder(db, orderNumber);
  const order = await orderState(db, orderNumber);
  const last = (await db.query<{ number: number }>(LAST_DELIVERY, orderNumber))[0]!.number;
  if (delivery.number <= last) return { repeated: true };
  checkMove("receive", order);
  if (delivery.number !== last + 1) {
    throw new Refusal(`The next delivery of purchase order ${orderNumber} is number ${last + 1}, not ${delivery.number}. Nothing was changed.`);
  }

  const onOrder = await db.query<OrderLine>(ORDER_LINES, orderNumber);
  const expected = onOrder.filter((line) => line.expected > 0);
  const arrived =
    delivery.lines === undefined
      ? expected.map((line) => ({ code: line.code, quantity: line.expected }))
      : await checkArrived(db, orderNumber, onOrder, delivery.lines);

  const came = new Map(arrived.map((line) => [line.code, line.quantity]));
  // In thousandths, so that three times 0.1 of a kilo leaves nothing over.
  const complete = expected.every((line) => Math.round((line.expected - (came.get(line.code) ?? 0)) * 1000) === 0);
  await addEvent(db, person, orderNumber, {
    number: order.event_number + 1,
    status: complete ? "received" : "partly_received",
    note: delivery.note,
    delivery: delivery.number,
  });
  await recordReceived(db, person, { order: orderNumber, number: delivery.number }, arrived);
  return { repeated: false };
}

/** The products that came, checked against the order: each is on it, and none is more than is still expected. */
async function checkArrived(
  db: TenantDb,
  orderNumber: number,
  onOrder: OrderLine[],
  lines: { product: string; quantity: number }[],
): Promise<{ code: string; quantity: number }[]> {
  const products = await findProducts(db, lines.map((line) => line.product));
  return products.map((product, index) => {
    const { quantity } = lines[index]!;
    checkQuantity(product, quantity);
    const line = onOrder.find((ordered) => ordered.code === product.code);
    const named = `${product.code} ${asData(product.name)}`;
    if (line === undefined) {
      throw new Refusal(
        `${named} isn't on purchase order ${orderNumber}. If it came as well, record it with record_stock_movements (reason bought). Nothing was changed.`,
      );
    }
    if (quantity > line.expected + 1e-6) {
      throw new Refusal(
        `Purchase order ${orderNumber} still expects ${quantityOf(line.expected, product.unit)} of ${named}, not ${quantityOf(quantity, product.unit)}. ` +
          "Receive what was ordered here, and record the extra with record_stock_movements (reason bought). Nothing was changed.",
      );
    }
    return { code: product.code, quantity };
  });
}

/** One event of an order's history. `by` is a person's ID; their name is looked up among the company's members. */
export interface OrderEvent extends Record<string, unknown> {
  status: OrderStatus;
  at: string;
  by: string;
  note: string | null;
  delivery_number: number | null;
  expected_on: string | null;
}

/** Everything about one order. */
export interface Order {
  number: number;
  status: OrderStatus;
  supplier: { number: number; name: string; phone: string | null };
  note: string | null;
  ordered_at: string;
  ordered_by: string;
  expected_on: string | null;
  late: boolean;
  total: string;
  lines: OrderLine[];
  history: OrderEvent[];
  next_delivery: number;
}

const ORDER_HEAD = sql`
  SELECT o.order_number AS number, o.status, o.note, o.total::text AS total, o.ordered_by,
         to_char(o.ordered_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS ordered_at,
         to_char(o.expected_on, 'YYYY-MM-DD') AS expected_on,
         o.status IN ('sent', 'partly_received') AND coalesce(o.expected_on < (now() AT TIME ZONE 'UTC')::date, false) AS late,
         s.supplier_number, s.name AS supplier_name, s.phone AS supplier_phone
  FROM public.purchase_order_states o
  JOIN public.suppliers s ON s.org_id = o.org_id AND s.supplier_number = o.supplier_number
  WHERE o.org_id = $1 AND o.order_number = $2`;

const ORDER_HISTORY = sql`
  SELECT status, to_char(happened_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at, done_by AS by, note, delivery_number,
         to_char(expected_on, 'YYYY-MM-DD') AS expected_on
  FROM public.purchase_order_events
  WHERE org_id = $1 AND order_number = $2
  ORDER BY event_number`;

/** One order with its lines and its history, or a refusal when the company has no such order. */
export async function readOrder(db: TenantDb, orderNumber: number): Promise<Order> {
  await orderState(db, orderNumber);
  type Head = Pick<Order, "number" | "status" | "note" | "total" | "ordered_by" | "ordered_at" | "expected_on" | "late"> & {
    supplier_number: number;
    supplier_name: string;
    supplier_phone: string | null;
  };
  const [head] = await db.query<Head & Record<string, unknown>>(ORDER_HEAD, orderNumber);
  const { supplier_number, supplier_name, supplier_phone, ...order } = head!;
  const lines = await db.query<OrderLine>(ORDER_LINES, orderNumber);
  const history = await db.query<OrderEvent>(ORDER_HISTORY, orderNumber);
  return {
    ...order,
    supplier: { number: supplier_number, name: supplier_name, phone: supplier_phone },
    lines,
    history,
    next_delivery: Math.max(0, ...history.map((event) => event.delivery_number ?? 0)) + 1,
  };
}

/** An order in the list. */
export interface OrderRow extends Record<string, unknown> {
  number: number;
  supplier: string;
  status: OrderStatus;
  total: string;
  products: number;
  ordered_on: string;
  expected_on: string | null;
  late: boolean;
}

const LIST_ORDERS = sql`
  SELECT o.order_number AS number, s.name AS supplier, o.status, o.total::text AS total, o.line_count AS products,
         to_char(o.ordered_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS ordered_on,
         to_char(o.expected_on, 'YYYY-MM-DD') AS expected_on,
         o.status IN ('sent', 'partly_received') AND coalesce(o.expected_on < (now() AT TIME ZONE 'UTC')::date, false) AS late
  FROM public.purchase_order_states o
  JOIN public.suppliers s ON s.org_id = o.org_id AND s.supplier_number = o.supplier_number
  WHERE o.org_id = $1
    AND o.status = ANY ($2::text[])
    AND ($3::integer IS NULL OR o.supplier_number = $3)
    AND ($4::text IS NULL OR EXISTS (
          SELECT FROM public.purchase_order_lines l
           WHERE l.org_id = o.org_id AND l.order_number = o.order_number AND l.product_code = $4))
    AND (NOT $5::boolean OR (o.status IN ('sent', 'partly_received') AND o.expected_on < (now() AT TIME ZONE 'UTC')::date))
    AND ($6::integer IS NULL OR o.order_number < $6)
  ORDER BY o.order_number DESC
  LIMIT $7`;

/** Orders in these states, the newest first, below the number `before`. Asks for one more than `limit`. */
export async function listOrders(
  db: TenantDb,
  filter: {
    statuses: readonly OrderStatus[];
    /** Only orders whose day has passed. */
    late?: boolean | undefined;
    supplierNumber?: number | undefined;
    productCode?: string | undefined;
  },
  page: { before?: number | undefined; limit: number },
): Promise<OrderRow[]> {
  return db.query<OrderRow>(
    LIST_ORDERS,
    [...filter.statuses],
    filter.supplierNumber ?? null,
    filter.productCode ?? null,
    filter.late ?? false,
    page.before ?? null,
    page.limit + 1,
  );
}
