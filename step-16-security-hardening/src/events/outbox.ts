// Step 15: the outbox and event log (specs/step-15-events/data-model.md; contracts/event-delivery.md
// "Raising"; research R7, R13). Each event is saved in the transaction of the change that caused it,
// so it exists exactly when the change was saved. event_sequences numbers each company's events; its
// row stays locked until commit, so the numbers commit in order, with no gaps: a reader that has seen
// number N has seen every event up to N. Every query is fixed SQL with the company as $1, under the
// company's rules (row-level security).
import { type TenantDb, sql } from "../sales/db";
import type { CreatedOrder } from "../sales/orders";
import type { Currency } from "../tenancy/settings";
import { EVENT_DATA, eventCustomerName } from "./catalog";
import { type EventName, ORDER_CREATED, THRESHOLD_REACHED } from "./names";

/** Who caused an event: the envelope's person and request. */
export type EventScope = { userId: string; requestId: string };

/** Takes the company's next event number. The row stays locked until the transaction ends. */
export const NEXT_SEQ = sql`
  INSERT INTO public.event_sequences AS s (org_id, last_seq) VALUES ($1, 1)
  ON CONFLICT (org_id) DO UPDATE SET last_seq = s.last_seq + 1
  RETURNING s.last_seq::text AS seq`;

/** $2 the number, $3 the name, $4 the content as JSON, $5 the key (or null), $6 the person, $7 the request. */
export const INSERT_EVENT = sql`
  INSERT INTO public.event_outbox (org_id, seq, name, data, dedup_key, created_by, request_id)
  VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)
  RETURNING event_id::text AS event_id`;

/**
 * Saves one event with the company's next number, in the caller's transaction, and gives its ID. The
 * content is checked against the event's schema first: an event that doesn't fit it is a bug, and
 * the whole change is rolled back rather than saved without its event.
 */
export async function insertEvent(
  db: TenantDb,
  scope: EventScope,
  name: EventName,
  data: Record<string, unknown>,
  dedupKey: string | null,
): Promise<string> {
  const content = EVENT_DATA[name].parse(data);
  const [next] = await db.query<{ seq: string }>(NEXT_SEQ);
  if (next === undefined) throw new Error("The event counter gave no number.");
  const [row] = await db.query<{ event_id: string }>(INSERT_EVENT, next.seq, name, JSON.stringify(content), dedupKey, scope.userId, scope.requestId);
  if (row === undefined) throw new Error("The event was not saved.");
  return row.event_id;
}

/**
 * The events a new order raises, in the order's own transaction: order.created, with the order's
 * number, date, total, currency and customer name only (no email, phone, address, city or lines),
 * then sales.threshold_reached if an order of the current UTC month took the month's sales to the
 * target. Gives the new events' IDs, for publishing after commit. `today` (YYYY-MM-DD, UTC) changes
 * only in tests.
 */
export async function recordOrderEvents(
  db: TenantDb,
  scope: EventScope,
  order: CreatedOrder,
  currency: Currency,
  today = new Date().toISOString().slice(0, 10),
): Promise<string[]> {
  const id = await insertEvent(
    db,
    scope,
    ORDER_CREATED,
    {
      order_id: order.order_id,
      order_date: order.order_date,
      total: order.total,
      currency,
      customer_name: eventCustomerName(order.customer),
    },
    null,
  );
  const ids = [id];
  if (order.order_date.slice(0, 7) === today.slice(0, 7)) ids.push(...(await recordThresholdEvent(db, scope, currency, today)));
  return ids;
}

/**
 * $2 the month's first day: the playbook's monthly revenue target, the month's revenue counted as
 * the monthly_revenue question counts it, and whether it reached the target. No row when no target
 * is set.
 */
export const MONTH_AGAINST_TARGET = sql`
  SELECT p.monthly_revenue_target::text AS target, r.revenue::numeric(14, 2)::text AS revenue,
         (r.revenue >= p.monthly_revenue_target) AS reached
    FROM public.company_playbooks AS p,
         (SELECT coalesce(sum(i.quantity * i.unit_price), 0) AS revenue
            FROM public.orders AS o
            JOIN public.order_items AS i ON i.org_id = o.org_id AND i.order_id = o.order_id
           WHERE o.org_id = $1 AND o.order_date >= $2::date AND o.order_date < ($2::date + interval '1 month')) AS r
   WHERE p.org_id = $1 AND p.monthly_revenue_target IS NOT NULL`;

/** $2 the key: whether this month and target already raised its event. */
export const KEY_TAKEN = sql`
  SELECT EXISTS (SELECT 1 FROM public.event_outbox WHERE org_id = $1 AND dedup_key = $2) AS taken`;

/**
 * sales.threshold_reached for the current UTC month, once per month and target (FR-011; research
 * R6): when the playbook has a target, the month's sales are at or above it, and no event has this
 * month and target's key yet. Every caller holds the company's order lock (src/sales/orders.ts), so
 * two orders crossing at once take turns here, and the second sees the first's event.
 */
export async function recordThresholdEvent(db: TenantDb, scope: EventScope, currency: Currency, today: string): Promise<string[]> {
  const month = today.slice(0, 7);
  const [row] = await db.query<{ target: string; revenue: string; reached: boolean }>(MONTH_AGAINST_TARGET, `${month}-01`);
  if (row === undefined || !row.reached) return [];
  const key = `${THRESHOLD_REACHED}:${month}:${row.target}`;
  const [taken] = await db.query<{ taken: boolean }>(KEY_TAKEN, key);
  if (taken?.taken === true) return [];
  const id = await insertEvent(db, scope, THRESHOLD_REACHED, { month, total: row.revenue, threshold: row.target, currency }, key);
  return [id];
}

/** The company's newest event number: 0 before its first event. Purged events still count. */
export const NEWEST_SEQ = sql`
  SELECT coalesce(max(last_seq), 0)::text AS newest FROM public.event_sequences WHERE org_id = $1`;

/**
 * One page of a poll, in one statement so that it reads one snapshot: the newest number, whether
 * `maxAgeMs` left events out, whether events after the cursor were purged, and up to $5 events of
 * name $2 after number $3 that are no older than $4 (null for no limit), oldest first.
 */
export const POLL_PAGE = sql`
  SELECT (SELECT coalesce(max(s.last_seq), 0) FROM public.event_sequences AS s WHERE s.org_id = $1)::text AS newest,
         (SELECT min(o.seq) FROM public.event_outbox AS o WHERE o.org_id = $1)::text AS oldest,
         EXISTS (
           SELECT 1 FROM public.event_outbox AS o
            WHERE o.org_id = $1 AND o.name = $2 AND o.seq > $3 AND o.occurred_at < $4::timestamptz
         ) AS skipped,
         coalesce((
           SELECT json_agg(page ORDER BY page.seq) FROM (
             SELECT o.seq, o.event_id::text AS "eventId", o.name,
                    to_char(o.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS timestamp, o.data
               FROM public.event_outbox AS o
              WHERE o.org_id = $1 AND o.name = $2 AND o.seq > $3
                AND ($4::timestamptz IS NULL OR o.occurred_at >= $4::timestamptz)
              ORDER BY o.seq
              LIMIT $5
           ) AS page
         ), '[]'::json) AS events`;

/** An event as poll and webhooks give it. */
export type PolledEvent = { eventId: string; name: EventName; timestamp: string; data: Record<string, unknown> };

/** What one poll read. */
export type PollPage = {
  /** The company's newest event number. */
  newest: number;
  /** The smallest number still kept, or null when no event is kept. */
  oldest: number | null;
  /** Whether events after the cursor were left out for being older than maxAgeMs. */
  skipped: boolean;
  /** The events after the cursor, with their numbers, oldest first. */
  events: (PolledEvent & { seq: number })[];
};

/** The company's newest event number. */
export async function newestSeq(db: TenantDb): Promise<number> {
  const [row] = await db.query<{ newest: string }>(NEWEST_SEQ);
  return Number(row?.newest ?? 0);
}

/** Reads one poll page: up to `limit` events of `name` after number `after`, no older than `floor`. */
export async function readPollPage(db: TenantDb, name: EventName, after: number, floor: string | null, limit: number): Promise<PollPage> {
  const [row] = await db.query<{ newest: string; oldest: string | null; skipped: boolean; events: (PolledEvent & { seq: number })[] }>(
    POLL_PAGE,
    name,
    after,
    floor,
    limit,
  );
  if (row === undefined) throw new Error("The poll read gave no row.");
  return {
    newest: Number(row.newest),
    oldest: row.oldest === null ? null : Number(row.oldest),
    skipped: row.skipped,
    events: row.events,
  };
}
