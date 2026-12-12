// Step 15: events/poll (specs/step-15-events/contracts/events-extension.md "events/poll"; research
// R13). A client reads the company's events of one name after its cursor, oldest first, in a
// read-only transaction under the company's rules, so only the caller's company's events exist.
//
// The cursor is a position in the company's numbering. `cursor: null` starts from now: no events, and
// the cursor at the newest number. When no more events wait, the new cursor jumps to the newest
// number, which is safe because the page and the newest number come from one snapshot, and the
// numbers commit in order (src/events/outbox.ts).
import type { TenantContext } from "../tenant";
import { type RouterEnv, withTenant } from "../tenancy/router";
import { cursorIsStale, decodeCursor, encodeCursor } from "./cursor";
import { invalidParams } from "./errors";
import { checkedParams, eventsLog } from "./request";
import { DEFAULT_MAX_EVENTS, NEXT_POLL_MS, RETENTION_MS } from "./names";
import { type PolledEvent, newestSeq, readPollPage } from "./outbox";
import { PollParams } from "./subscription";

/** events/poll's result. The SDK adds `resultType: "complete"`. */
export type PollResult = {
  events: PolledEvent[];
  cursor: string;
  truncated: boolean;
  hasMore: boolean;
  nextPollMs: number;
};

/** The oldest time `maxAgeMs` allows, or null when it reaches past the 30 days kept anyway. */
function floorOf(maxAgeMs: number | undefined, nowMs: number): string | null {
  if (maxAgeMs === undefined || maxAgeMs >= RETENTION_MS) return null;
  return new Date(nowMs - maxAgeMs).toISOString();
}

/** events/poll for the caller's company. `nowMs` changes only in tests. */
export async function pollEvents(ctx: TenantContext, routerEnv: RouterEnv, params: unknown, nowMs = Date.now()): Promise<PollResult> {
  const request = checkedParams(ctx, "events/poll", PollParams, params);
  const position = request.cursor === null ? null : decodeCursor(request.cursor);
  if (request.cursor !== null && position === null) {
    eventsLog(ctx, "events/poll", { name: request.name, outcome: "invalid_params", field: "cursor" });
    throw invalidParams("cursor");
  }

  // From now: no events, and the cursor at the newest number.
  if (position === null) {
    const newest = await withTenant(ctx, routerEnv, "read", newestSeq);
    eventsLog(ctx, "events/poll", { name: request.name, outcome: "ok", events: 0, truncated: false });
    return { events: [], cursor: encodeCursor(newest, nowMs), truncated: false, hasMore: false, nextPollMs: NEXT_POLL_MS };
  }

  const maxEvents = request.maxEvents ?? DEFAULT_MAX_EVENTS;
  const page = await withTenant(ctx, routerEnv, "read", (db) =>
    readPollPage(db, request.name, position.seq, floorOf(request.maxAgeMs, nowMs), maxEvents + 1),
  );
  const hasMore = page.events.length > maxEvents;
  const events = page.events.slice(0, maxEvents);
  const last = events.at(-1);
  // Events after the cursor were purged when the oldest number still kept is past the next one.
  const purged = position.seq < page.newest && (page.oldest === null || page.oldest > position.seq + 1);
  const truncated = cursorIsStale(position, nowMs) || page.skipped || purged;
  const cursor = encodeCursor(hasMore && last !== undefined ? last.seq : page.newest, nowMs);
  eventsLog(ctx, "events/poll", { name: request.name, outcome: "ok", events: events.length, truncated });
  return {
    events: events.map(({ eventId, name, timestamp, data }) => ({ eventId, name, timestamp, data })),
    cursor,
    truncated,
    hasMore,
    nextPollMs: NEXT_POLL_MS,
  };
}
