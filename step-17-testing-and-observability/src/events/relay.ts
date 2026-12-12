// Step 15: the outbox relay, run by the hourly cron (specs/step-15-events/contracts/event-delivery.md
// "Publishing"; research R7, R13). The fast path sends each event's message right after commit, but a
// send can fail after the event is saved. Once an hour the relay sends a message for every event that
// still has none after 2 minutes, and deletes the events past the 30 days kept.
//
// No person is behind it, so it runs as its own service identity, service:outbox-relay, with the least
// it needs: per company, a read of the waiting events and a delete that the restrictive expired_only
// policy limits to old events. Each company is handled in its own transactions, under its rules.
import { inSpan } from "../observability/spans";
import { type RouterEnv, withTenant } from "../tenancy/router";
import { type TierEnv, resolveTier } from "../tenancy/tier";
import { type TenantDb, sql } from "../sales/db";
import { ID_PATTERN } from "../tenant";
import type { EventsProducer } from "./publish";

/** Who the relay acts as, in its log lines. It names no person. */
export const RELAY_ACTOR = "service:outbox-relay";

/** The most events one run sends again for one company. */
export const MAX_RESENT = 100;

/** What the relay needs: the tenant databases, the tier cache and the sign-in database. */
export interface RelayEnv extends RouterEnv, TierEnv {
  DB: D1Database;
}

/** $2 how many: the events with no message after 2 minutes that delivery hasn't given up on, oldest first. */
export const WAITING_EVENTS = sql`
  SELECT event_id::text AS event_id, created_by, request_id
    FROM public.event_outbox
   WHERE org_id = $1 AND published_at IS NULL AND set_aside_at IS NULL AND occurred_at < now() - interval '2 minutes'
   ORDER BY occurred_at
   LIMIT $2`;

/** Deletes the events past the 30 days kept, and counts them. */
export const PURGE_EVENTS = sql`
  WITH gone AS (
    DELETE FROM public.event_outbox WHERE org_id = $1 AND occurred_at < now() - interval '30 days' RETURNING 1
  )
  SELECT count(*)::int AS deleted FROM gone`;

/** Every company in D1. */
export async function companyIds(db: D1Database): Promise<string[]> {
  const { results } = await db.prepare(`SELECT id FROM organization ORDER BY id`).all<{ id: string }>();
  return results.map((row) => row.id).filter((id) => ID_PATTERN.test(id));
}

/** One company's run: the messages sent again, then the purge. */
async function relayCompany(env: RelayEnv, producer: EventsProducer, orgId: string): Promise<void> {
  const requestId = `relay-${crypto.randomUUID()}`;
  const tier = await resolveTier(env, { orgId, requestId });
  const scope = { orgId, tier, requestId };
  const waiting = await withTenant(scope, env, "read", (db: TenantDb) =>
    db.query<{ event_id: string; created_by: string; request_id: string }>(WAITING_EVENTS, MAX_RESENT),
  );
  // Each message carries the envelope of the change that raised its event, as the fast path's does.
  const messages = waiting
    .filter((row) => ID_PATTERN.test(row.created_by) && row.request_id.length >= 1 && row.request_id.length <= 64)
    .map((row) => ({
      body: { v: 1 as const, envelope: { orgId, userId: row.created_by, requestId: row.request_id }, event_id: row.event_id, continued: 0 },
    }));
  if (messages.length > 0) {
    await inSpan("queue.send", { queue: "events", messages: messages.length, "request.id": requestId }, () => producer.sendBatch(messages));
  }
  const [purged] = await withTenant(scope, env, "write", (db: TenantDb) => db.query<{ deleted: number }>(PURGE_EVENTS));
  console.log(
    JSON.stringify({ org: orgId, request: requestId, actor: RELAY_ACTOR, event: "outbox.relay", resent: messages.length, deleted: purged?.deleted ?? 0 }),
  );
}

/**
 * The relay's run over every company. One company's failure is logged and the others go on: the next
 * hour's run tries it again.
 */
export async function runRelay(env: RelayEnv, producer: EventsProducer): Promise<void> {
  for (const orgId of await companyIds(env.DB)) {
    try {
      await relayCompany(env, producer, orgId);
    } catch (error) {
      console.error(
        JSON.stringify({ org: orgId, request: null, actor: RELAY_ACTOR, event: "outbox.relay_failed", error: error instanceof Error ? error.name : typeof error }),
      );
    }
  }
}
