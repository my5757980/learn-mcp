// Step 15: the events queue's consumers (specs/step-15-events/contracts/event-delivery.md "The consumer,
// per message" and "The dead-letter consumer"; research R8 to R12). The same Worker that serves /mcp
// consumes learn-mcp-step-18-events and its dead-letter queue, one message at a time. A message carries
// only the tenant envelope and the event's ID: the company's database comes from its tier, the event
// from the outbox, and the people to send it to from D1 at delivery time, so a person removed since the
// event was raised gets nothing.
//
// Each person's subscriptions and delivery ledger are in their own UserState object. A delivery is
// claimed there before it is sent and recorded after, so a message handed over twice, or two copies at
// once, never sends a subscriber the same event twice. A failure that may pass sends the message round
// again after a growing wait; after its last try it goes to the dead-letter queue, which sets the event
// aside. One invocation sends at most 15 requests, then hands the rest to a continuation message.
import type { ClaimedDelivery, DeliveryEvent, DeliveryResult } from "../state/deliveries";
import { inSpan } from "../observability/spans";
import { type TenantDb, sql } from "../sales/db";
import { TenantSetupError, type RouterEnv, withTenant } from "../tenancy/router";
import { type TierEnv, resolveTier } from "../tenancy/tier";
import { ID_PATTERN } from "../tenant";
import { encodeCursor } from "./cursor";
import { isEventName } from "./names";
import type { PolledEvent } from "./outbox";
import { EventMessage, type EventsProducer, MAX_CONTINUATIONS } from "./publish";
import { EVENTS_MAX_TRIES, retryDelaySeconds } from "./queue-names";
import { cachedResolve, sendWebhook } from "./webhook/send";

/** What the consumers need: the tenant databases, the tier cache and the sign-in database. */
export interface EventsEnv extends RouterEnv, TierEnv {
  DB: D1Database;
}

/** What delivery needs from one person's UserState object (src/state/user-state.ts). */
export interface DeliveryStore {
  claimDeliveries(event: DeliveryEvent, max: number): Promise<ClaimedDelivery[]>;
  recordDelivery(eventId: string, subscriptionId: string, result: DeliveryResult): Promise<void>;
  failDeliveries(eventId: string, reason: string): Promise<number>;
}

/** The object of one person in one company: the Worker's own binding, or a test's stand-in. */
export type StoreOf = (person: { orgId: string; userId: string }) => DeliveryStore;

/** The most people one delivery reads from D1. A company of this step's size has far fewer. */
const MAX_MEMBERS = 1000;

/** The most requests one invocation sends before it hands the rest to a continuation (research R12). */
export const SEND_BUDGET = 15;

/**
 * Marks the event published, if it isn't yet and isn't set aside, and reads it: one row, or none
 * when the event is gone (purged) or was set aside.
 */
export const MARK_PUBLISHED = sql`
  UPDATE public.event_outbox SET published_at = coalesce(published_at, now())
   WHERE org_id = $1 AND event_id = $2 AND set_aside_at IS NULL
  RETURNING seq::text AS seq, event_id::text AS "eventId", name,
            to_char(occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS timestamp, data`;

/** The event to deliver, marked published, or null. */
export async function markPublished(db: TenantDb, eventId: string): Promise<(PolledEvent & { seq: number }) | null> {
  const [row] = await db.query<{ seq: string; eventId: string; name: string; timestamp: string; data: Record<string, unknown> }>(
    MARK_PUBLISHED,
    eventId,
  );
  if (row === undefined || !isEventName(row.name)) return null;
  return { seq: Number(row.seq), eventId: row.eventId, name: row.name, timestamp: row.timestamp, data: row.data };
}

/** The company's current members and admins, read from D1 right before delivery. */
export async function currentMemberIds(db: D1Database, orgId: string): Promise<string[]> {
  const { results } = await db
    .prepare(`SELECT userId FROM member WHERE organizationId = ?1 AND role IN ('member', 'admin') ORDER BY createdAt, id LIMIT ?2`)
    .bind(orgId, MAX_MEMBERS)
    .all<{ userId: string }>();
  return results.map((row) => row.userId).filter((id) => ID_PATTERN.test(id));
}

/** A webhook's body: the event, and the subscription's safe cursor (never this event's own position). */
export function webhookBody(event: PolledEvent, watermark: number, nowMs: number): string {
  return JSON.stringify({ eventId: event.eventId, name: event.name, timestamp: event.timestamp, data: event.data, cursor: encodeCursor(watermark, nowMs) });
}

/** The line every log about a parsed message starts with: never a URL, a secret or event content. */
type About = { org: string; request: string; event_id: string; attempt: number; continued: number };

/** Logs a message that failed the schema: its ID, its try and where it failed, never its values. */
function logInvalid(event: string, message: Message<unknown>, error: { issues: { path: PropertyKey[]; code: string }[] }): void {
  const [issue] = error.issues;
  const where = issue === undefined ? "" : `${issue.path.map(String).join(".") || "(message)"}: ${issue.code}`;
  console.error(JSON.stringify({ org: null, request: null, event, message: message.id, attempt: message.attempts, issue: where }));
}

/** After an error: a company this Worker has no database for is acknowledged; anything else is tried again. */
function afterError(message: Message<unknown>, about: About, error: unknown, retryEvent: string): void {
  if (error instanceof TenantSetupError) {
    console.error(JSON.stringify({ ...about, event: "event.unknown_company", ref: error.reference }));
    message.ack();
    return;
  }
  const delaySeconds = retryDelaySeconds(message.attempts);
  console.error(JSON.stringify({ ...about, event: retryEvent, error: error instanceof Error ? error.name : typeof error, delay: delaySeconds }));
  message.retry({ delaySeconds });
}

/** Handles a delivery from the events queue, one message at a time. */
export async function handleEventBatches(batch: MessageBatch<unknown>, env: EventsEnv, storeOf: StoreOf, producer: EventsProducer): Promise<void> {
  for (const message of batch.messages) await handleEventMessage(message, env, storeOf, producer);
}

async function handleEventMessage(message: Message<unknown>, env: EventsEnv, storeOf: StoreOf, producer: EventsProducer): Promise<void> {
  // 1. The schema. Trying again can't fix a message that fails it.
  const parsed = EventMessage.safeParse(message.body);
  if (!parsed.success) {
    logInvalid("event.invalid", message, parsed.error);
    message.ack();
    return;
  }
  const { envelope, event_id, continued } = parsed.data;
  const about: About = { org: envelope.orgId, request: envelope.requestId, event_id, attempt: message.attempts, continued };

  try {
    // 2. Where the company's rows live. 3. The event, marked published, under the company's rules.
    const tier = await resolveTier(env, { orgId: envelope.orgId, requestId: envelope.requestId });
    const event = await withTenant({ orgId: envelope.orgId, tier, requestId: envelope.requestId }, env, "write", (db) =>
      markPublished(db, event_id),
    );
    if (event === null) {
      console.log(JSON.stringify({ ...about, event: "event.skipped", why: "gone_or_set_aside" }));
      message.ack();
      return;
    }

    // 4. The company's members now. 5. Each one's due deliveries, claimed. 6. Each checked, signed, sent and recorded.
    const resolve = cachedResolve();
    let budget = SEND_BUDGET;
    let mayRetry = false;
    let delivered = 0;
    let failed = 0;
    for (const userId of await currentMemberIds(env.DB, envelope.orgId)) {
      if (budget === 0) break;
      const store = storeOf({ orgId: envelope.orgId, userId });
      const claims = await store.claimDeliveries({ eventId: event.eventId, seq: event.seq, name: event.name }, budget);
      for (const claim of claims) {
        budget -= 1;
        const outcome = await sendWebhook(
          { url: claim.url, body: webhookBody(event, claim.watermark, Date.now()), secrets: claim.secrets, webhookId: claim.webhookId, subscriptionId: claim.id },
          resolve,
        );
        const result: DeliveryResult = outcome.ok ? { ok: true } : { ok: false, reason: outcome.reason, final: outcome.final };
        await store.recordDelivery(event.eventId, claim.id, result);
        if (outcome.ok) {
          delivered += 1;
          console.log(JSON.stringify({ ...about, event: "event.delivered", subscription: claim.id, status: outcome.status }));
        } else {
          failed += 1;
          if (!outcome.final) mayRetry = true;
          console.error(JSON.stringify({ ...about, event: "event.delivery_failed", subscription: claim.id, reason: outcome.reason, final: outcome.final }));
        }
      }
    }

    // 7. A failure that may pass: the same message again, after a wait. Its next try claims only what
    // isn't done. Otherwise, with the budget spent, a continuation carries on; else the message is done.
    console.log(JSON.stringify({ ...about, event: "event.handled", delivered, failed, retry: mayRetry, budget_left: budget }));
    if (mayRetry) {
      message.retry({ delaySeconds: retryDelaySeconds(message.attempts) });
      return;
    }
    if (budget === 0) {
      if (continued < MAX_CONTINUATIONS) {
        await inSpan("queue.send", { queue: "events", messages: 1, "request.id": envelope.requestId }, () =>
          producer.sendBatch([{ body: { v: 1, envelope, event_id, continued: continued + 1 } }]),
        );
        console.log(JSON.stringify({ ...about, event: "event.continued" }));
      } else {
        console.error(JSON.stringify({ ...about, event: "event.budget_exhausted" }));
      }
    }
    message.ack();
  } catch (error) {
    afterError(message, about, error, "event.retry");
  }
}

/** Why a set-aside event was set aside, as the outbox records it. */
export const SET_ASIDE_REASON = `delivery failed after ${EVENTS_MAX_TRIES} tries`;

/** $2 the event, $3 the reason: sets the event aside, unless it already is. It can still be polled. */
export const SET_ASIDE = sql`
  UPDATE public.event_outbox SET set_aside_at = now(), set_aside_reason = $3
   WHERE org_id = $1 AND event_id = $2 AND set_aside_at IS NULL
  RETURNING seq::text AS seq`;

/** Handles a delivery from the dead-letter queue: events whose delivery failed all its tries. */
export async function handleDeadEvents(batch: MessageBatch<unknown>, env: EventsEnv, storeOf: StoreOf): Promise<void> {
  for (const message of batch.messages) await handleDeadEvent(message, env, storeOf);
}

async function handleDeadEvent(message: Message<unknown>, env: EventsEnv, storeOf: StoreOf): Promise<void> {
  const parsed = EventMessage.safeParse(message.body);
  if (!parsed.success) {
    logInvalid("event.dead_invalid", message, parsed.error);
    message.ack();
    return;
  }
  const { envelope, event_id, continued } = parsed.data;
  const about: About = { org: envelope.orgId, request: envelope.requestId, event_id, attempt: message.attempts, continued };
  try {
    const tier = await resolveTier(env, { orgId: envelope.orgId, requestId: envelope.requestId });
    const rows = await withTenant({ orgId: envelope.orgId, tier, requestId: envelope.requestId }, env, "write", (db) =>
      db.query<{ seq: string }>(SET_ASIDE, event_id, SET_ASIDE_REASON),
    );
    // The deliveries still waiting are given up on, so each subscription's cursor can move past them.
    let failed = 0;
    for (const userId of await currentMemberIds(env.DB, envelope.orgId)) {
      failed += await storeOf({ orgId: envelope.orgId, userId }).failDeliveries(event_id, SET_ASIDE_REASON);
    }
    console.log(JSON.stringify({ ...about, event: "event.set_aside", changed: rows.length > 0, failed }));
    message.ack();
  } catch (error) {
    afterError(message, about, error, "event.dead_retry");
  }
}
