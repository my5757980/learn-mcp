// The stock ledger. This is the only file that adds to stock_movements (ARCHITECTURE.md, R6).
//
// Stock is the sum of a product's movements, so a movement that takes goods out must first know the sum, and nobody
// else may add one meanwhile. Every writer here therefore locks its products first, always in the order of their
// codes, so two people can't both sell the last one and no two calls can wait for each other. Then it adds up, checks,
// and writes. All lines of a call are saved, or none.

import { z } from "zod";
import { Refusal } from "../refusal";
import type { MovementReason } from "../shared/stock-rules";
import { REASONS_IN, REASONS_OUT, comesIn } from "../shared/stock-rules";
import { asData } from "../shared/text";
import { type Unit, quantityOf } from "../shared/units";
import { type TenantDb, sql } from "../tenancy/db";
import type { TenantContext } from "../tenant";
import { readCursor, writeCursor } from "../shared/cursor";
import { type FoundProduct, type ProductName, checkQuantity, findActiveProducts } from "./products";

/** Who records it. The company is the transaction's own. */
type Person = Pick<TenantContext, "userId">;

/** The reasons a person can give. */
export type GivenReason = (typeof REASONS_IN)[number] | (typeof REASONS_OUT)[number];

/** What one line of a call did to a product's stock. */
export interface Recorded {
  product: ProductName;
  before: number;
  change: number;
  after: number;
}

/** NO KEY UPDATE: rows that only point at the product, such as a new order's lines, needn't wait. */
const LOCK_PRODUCTS = sql`
  SELECT product_code FROM public.products
  WHERE org_id = $1 AND product_code = ANY ($2::text[])
  ORDER BY product_code FOR NO KEY UPDATE`;

const ON_HAND = sql`
  SELECT product_code AS code, sum(quantity)::float8 AS on_hand FROM public.stock_movements
  WHERE org_id = $1 AND product_code = ANY ($2::text[])
  GROUP BY product_code`;

const ADD_MOVEMENTS = sql`
  INSERT INTO public.stock_movements (org_id, product_code, recorded_by, reason, quantity, note, order_number, delivery_number)
  SELECT $1, line.code, $2, line.reason, line.quantity, $6, $7::integer, $8::integer
  FROM unnest($3::text[], $4::text[], $5::numeric[]) AS line(code, reason, quantity)`;

/** Locks the products, then adds up their movements. A product without any is missing from the answer. */
async function lockAndAddUp(db: TenantDb, codes: string[]): Promise<Map<string, number>> {
  await db.query(LOCK_PRODUCTS, codes);
  // A statement of its own, after the locks: it sees what the transactions before it have saved.
  const rows = await db.query<{ code: string; on_hand: number }>(ON_HAND, codes);
  return new Map(rows.map((row) => [row.code, row.on_hand]));
}

/** Writes the lines. `delivery` names the order's delivery for goods received against it. */
async function addMovements(
  db: TenantDb,
  person: Person,
  lines: { code: string; reason: MovementReason; quantity: number }[],
  note: string | undefined,
  delivery?: { order: number; number: number },
): Promise<void> {
  await db.query(
    ADD_MOVEMENTS,
    person.userId,
    lines.map((line) => line.code),
    lines.map((line) => line.reason),
    lines.map((line) => line.quantity),
    note ?? null,
    delivery?.order ?? null,
    delivery?.number ?? null,
  );
}

/** Three decimals, as the database keeps them, so that 0.1 + 0.2 is 0.3. */
const rounded = (quantity: number) => Math.round(quantity * 1000) / 1000;

/** Records goods that came in or went out for one reason. Refuses to take out more than there is. */
export async function recordMovements(
  db: TenantDb,
  person: Person,
  reason: GivenReason,
  lines: { product: string; quantity: number }[],
  note?: string,
): Promise<Recorded[]> {
  const products = await findActiveProducts(db, lines.map((line) => line.product));
  products.forEach((product, index) => checkQuantity(product, lines[index]!.quantity));
  const onHand = await lockAndAddUp(db, products.map((product) => product.code));
  const sign = comesIn(reason) ? 1 : -1;
  const recorded = products.map((product, index) => {
    const before = onHand.get(product.code) ?? 0;
    const change = sign * lines[index]!.quantity;
    return { product, before, change, after: rounded(before + change) };
  });
  const short = recorded.filter((line) => line.after < 0);
  if (short.length > 0) {
    const problems = short.map(
      ({ product, before, change }) =>
        `${product.code} ${asData(product.name)} has ${quantityOf(before, product.unit)}, not ${quantityOf(-change, product.unit)}`,
    );
    throw new Refusal(
      `Not recorded, because the stock can't go below zero: ${problems.join("; ")}. Nothing was changed. ` +
        "If the shelf really has more, count it first with record_stock_count.",
    );
  }
  await addMovements(db, person, recorded.map((line) => ({ code: line.product.code, reason, quantity: line.change })), note);
  return recorded;
}

/**
 * Records what somebody counted on the shelf, and works out the difference. A count that finds no difference is
 * recorded too, so the day of the last count is known. The first thing ever recorded for a product is its opening
 * stock, not a difference.
 */
export async function recordCount(
  db: TenantDb,
  person: Person,
  lines: { product: string; counted: number }[],
  note?: string,
): Promise<Recorded[]> {
  const products = await findActiveProducts(db, lines.map((line) => line.product));
  products.forEach((product, index) => checkQuantity(product, lines[index]!.counted, "counted"));
  const onHand = await lockAndAddUp(db, products.map((product) => product.code));
  const recorded = products.map((product, index) => {
    const before = onHand.get(product.code) ?? 0;
    const after = lines[index]!.counted;
    return { product, before, change: rounded(after - before), after };
  });
  await addMovements(
    db,
    person,
    recorded.map(({ product, change }) => ({
      code: product.code,
      reason: !onHand.has(product.code) && change > 0 ? ("opening" as const) : ("count" as const),
      quantity: change,
    })),
    note,
  );
  return recorded;
}

/** Records what new products start with. Nobody else sees them before this transaction ends, so there is nothing to lock. */
export async function recordOpening(db: TenantDb, person: Person, products: { code: string; quantity: number }[]): Promise<void> {
  if (products.length > 0) await addMovements(db, person, products.map((product) => ({ ...product, reason: "opening" })), undefined);
}

/**
 * Records the goods of one delivery against its order. src/inventory/orders.ts has checked them, holds the order's
 * lock, and has written the delivery's event, which these rows point at.
 */
export async function recordReceived(
  db: TenantDb,
  person: Person,
  delivery: { order: number; number: number },
  lines: { code: string; quantity: number }[],
): Promise<void> {
  await lockAndAddUp(db, lines.map((line) => line.code));
  await addMovements(db, person, lines.map((line) => ({ ...line, reason: "received" })), undefined, delivery);
}

/** One movement, with the stock after it. */
export interface Movement extends Record<string, unknown> {
  code: string;
  name: string;
  unit: Unit;
  at: string;
  by: string;
  reason: MovementReason;
  change: number;
  after: number;
  note: string | null;
  order_number: number | null;
  delivery_number: number | null;
}

/**
 * The balance is worked out over all of a product's movements before anything is filtered, so it is the stock as it
 * was at that moment, whatever the list shows.
 */
const LIST_MOVEMENTS = sql`
  SELECT m.product_code AS code, p.name, p.unit,
         to_char(m.recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at,
         m.recorded_by AS by, m.reason, m.quantity::float8 AS change, m.balance::float8 AS after, m.note,
         m.order_number, m.delivery_number, m.recorded_at::text AS position, m.movement_id::text AS id
  FROM (
    SELECT sm.*, sum(sm.quantity) OVER (PARTITION BY sm.product_code ORDER BY sm.recorded_at, sm.movement_id) AS balance
    FROM public.stock_movements sm
    WHERE sm.org_id = $1 AND ($2::text IS NULL OR sm.product_code = $2)
  ) m
  JOIN public.products p ON p.org_id = m.org_id AND p.product_code = m.product_code
  WHERE ($3::text IS NULL OR m.reason = $3)
    AND m.recorded_at > now() - make_interval(days => $4::integer)
    AND ($5::text IS NULL OR (m.recorded_at, m.movement_id) < ($5::timestamptz, $6::uuid))
  ORDER BY m.recorded_at DESC, m.movement_id DESC
  LIMIT $7`;

/** Where a page of history ended: the last movement's moment, to the microsecond, and its ID. */
const MovementPosition = z.tuple([z.string().regex(/^\d{4}-\d{2}-\d{2} [\d:.]{8,15}[+-]\d{2}(:\d{2})?$/), z.uuid()]);

/** One page of the history, the newest first. */
export async function listMovements(
  db: TenantDb,
  filter: { product?: FoundProduct | undefined; reason?: MovementReason | undefined; days: number },
  page: { cursor?: string | undefined; limit: number },
): Promise<{ rows: Movement[]; next: string | undefined }> {
  const [position, id] = page.cursor === undefined ? [null, null] : readCursor(page.cursor, MovementPosition);
  const found = await db.query<Movement & { position: string; id: string }>(
    LIST_MOVEMENTS,
    filter.product?.code ?? null,
    filter.reason ?? null,
    filter.days,
    position,
    id,
    page.limit + 1,
  );
  const rows = found.slice(0, page.limit);
  const last = rows.at(-1);
  const next = found.length > page.limit && last !== undefined ? writeCursor([last.position, last.id]) : undefined;
  return { rows: rows.map(({ position: _position, id: _id, ...row }) => row as Movement), next };
}
