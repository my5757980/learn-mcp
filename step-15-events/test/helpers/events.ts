import type pg from "pg";
import { vi } from "vitest";

// Step 15: the event outbox as the owner sees it (specs/step-15-events/data-model.md), for the events
// tests. The owner bypasses the rules, so each read names its company. Every saved order now sends a
// message to the local events queue, whose broker runs the Worker's consumer in the background; a test
// file waits for its events to be taken before it ends, so no background write runs into another file.

/** One outbox row, as a test compares it. */
export interface OutboxRow {
  seq: number;
  event_id: string;
  name: string;
  data: Record<string, unknown>;
  dedup_key: string | null;
  created_by: string;
  request_id: string;
  published: boolean;
  set_aside_reason: string | null;
}

/** The company's events, oldest first. */
export async function outboxRows(owner: pg.Client, orgId: string): Promise<OutboxRow[]> {
  const { rows } = await owner.query<OutboxRow>(
    `SELECT seq::int AS seq, event_id::text AS event_id, name, data, dedup_key, created_by, request_id,
            published_at IS NOT NULL AS published, set_aside_reason
       FROM public.event_outbox WHERE org_id = $1 ORDER BY seq`,
    [orgId],
  );
  return rows;
}

/** The company's last event number, or 0 before its first event. */
export async function lastSeq(owner: pg.Client, orgId: string): Promise<number> {
  const { rows } = await owner.query<{ n: number }>("SELECT coalesce(max(last_seq), 0)::int AS n FROM public.event_sequences WHERE org_id = $1", [orgId]);
  return rows[0].n;
}

/**
 * Waits until every event of the company has been taken by the consumer or set aside, so its
 * background work is over. Gives the rows.
 */
export async function waitForPublished(owner: pg.Client, orgId: string, timeout = 30_000): Promise<OutboxRow[]> {
  const until = Date.now() + timeout;
  for (;;) {
    const rows = await outboxRows(owner, orgId);
    if (rows.every((row) => row.published || row.set_aside_reason !== null)) return rows;
    if (Date.now() > until) throw new Error(`events of ${orgId} still waiting after ${timeout} ms: ${rows.filter((row) => !row.published).map((row) => row.seq)}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/** The JSON log lines the Worker writes in this isolate, the consumer's among them, kept quiet. */
export interface LogWatch {
  lines(): Record<string, unknown>[];
  /** Waits for a line that matches, and gives it. */
  waitFor(match: (line: Record<string, unknown>) => boolean, timeout?: number): Promise<Record<string, unknown>>;
  restore(): void;
}

/** Starts collecting console.log and console.error lines that are JSON objects. */
export function watchLogs(): LogWatch {
  const seen: Record<string, unknown>[] = [];
  const keep = (text: unknown) => {
    try {
      const parsed = JSON.parse(String(text)) as unknown;
      if (typeof parsed === "object" && parsed !== null) seen.push(parsed as Record<string, unknown>);
    } catch {
      // Not one of the Worker's JSON lines.
    }
  };
  const log = vi.spyOn(console, "log").mockImplementation(keep);
  const error = vi.spyOn(console, "error").mockImplementation(keep);
  return {
    lines: () => [...seen],
    async waitFor(match, timeout = 30_000) {
      await vi.waitUntil(() => seen.some(match), { timeout, interval: 50 });
      return seen.find(match) as Record<string, unknown>;
    },
    restore() {
      log.mockRestore();
      error.mockRestore();
    },
  };
}
