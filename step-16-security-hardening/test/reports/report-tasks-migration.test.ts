import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyMigrations } from "../../db/runner.ts";
import { inRolledBackTransaction, ownerClient, saffronOwnerClient, scratchDatabase } from "../helpers/pg";

// Migration 0018 (specs/step-14-tasks/data-model.md): a run has a period of whole months instead of a
// year, two more states, its progress, the question a report of more than 12 months asks, the answer,
// and a cancellation, in every tenant database. report-tables.test.ts keeps 0017's rules;
// connector-role.test.ts the role's columns.

let shared: pg.Client;
let saffron: pg.Client;
beforeAll(async () => {
  shared = await ownerClient();
  saffron = await saffronOwnerClient();
});
afterAll(async () => {
  await shared.end();
  await saffron.end();
});

const databases = () => [
  ["the shared database", shared],
  ["Saffron's database", saffron],
] as const;

/** A run ID no fixture uses. */
const RUN = "00000000-0000-4000-8000-000000000514";
const AT = "2026-12-10T10:00:00Z";
const DAY_LATER = "2026-12-11T10:00:00Z";
const WEEK_LATER = "2026-12-17T10:00:00Z";

/** 18 months, which asks first. */
const LONG = { period_start: "2025-07-01", period_end: "2026-12-01" };
/** The question, asked with its 24-hour window. */
const ASKED = { asked_at: AT, answer_by: DAY_LATER };
/** The totals and window of a saved report. */
const SAVED = { orders: 10, units: 25, revenue_cents: 123450, ready_at: AT, approve_by: WEEK_LATER };

/** fixture-b's run for 2026, with the values given. Every column not named takes a valid value. */
function runRow(values: Partial<Record<string, unknown>> = {}): [string, unknown[]] {
  const row = {
    org_id: "fixture-b",
    run_id: RUN,
    period_start: "2026-01-01",
    period_end: "2026-12-01",
    created_by: "fixture_member",
    request_id: "test-request",
    state: "building",
    step: "starting",
    ...values,
  };
  const columns = Object.keys(row);
  return [
    `INSERT INTO public.sales_reports (${columns.join(", ")}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")})`,
    Object.values(row),
  ];
}

/** The SQLSTATE of the last statement, or "ok": each attempt runs in its own rolled-back transaction. */
async function outcome(client: pg.Client, statements: [string, unknown[]][]): Promise<string> {
  return inRolledBackTransaction(client, async () => {
    try {
      for (const [text, values] of statements) await client.query(text, values);
      return "ok";
    } catch (error) {
      return (error as { code?: string }).code ?? "no code";
    }
  });
}

describe("migration 0018, in every tenant database", () => {
  it("replaces the year with the period, and adds the task's columns", async () => {
    for (const [name, client] of databases()) {
      const { rows } = await client.query<{ name: string; type: string; nullable: string; fallback: string | null }>(
        `SELECT column_name AS name, data_type AS type, is_nullable AS nullable, column_default AS fallback
           FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'sales_reports'
            AND column_name IN ('report_year', 'period_start', 'period_end', 'orders_to_read', 'pages_total', 'pages_read',
              'asked_at', 'answer_by', 'answer', 'answered_at', 'cancelled_by', 'cancel_reason', 'updated_at')
          ORDER BY ordinal_position`,
      );
      expect(rows, name).toEqual([
        { name: "period_start", type: "date", nullable: "NO", fallback: null },
        { name: "period_end", type: "date", nullable: "NO", fallback: null },
        { name: "orders_to_read", type: "integer", nullable: "YES", fallback: null },
        { name: "pages_total", type: "integer", nullable: "YES", fallback: null },
        { name: "pages_read", type: "integer", nullable: "NO", fallback: "0" },
        { name: "asked_at", type: "timestamp with time zone", nullable: "YES", fallback: null },
        { name: "answer_by", type: "timestamp with time zone", nullable: "YES", fallback: null },
        { name: "answer", type: "text", nullable: "YES", fallback: null },
        { name: "answered_at", type: "timestamp with time zone", nullable: "YES", fallback: null },
        { name: "cancelled_by", type: "text", nullable: "YES", fallback: null },
        { name: "cancel_reason", type: "text", nullable: "YES", fallback: null },
        { name: "updated_at", type: "timestamp with time zone", nullable: "NO", fallback: "now()" },
      ]);
    }
  });

  it("keeps row-level security enabled and forced on the runs", async () => {
    for (const [name, client] of databases()) {
      const { rows } = await client.query(
        "SELECT relrowsecurity AS enabled, relforcerowsecurity AS forced FROM pg_class WHERE oid = 'public.sales_reports'::regclass",
      );
      expect(rows, name).toEqual([{ enabled: true, forced: true }]);
    }
  });

  it("accepts a run in each new state, in each database", async () => {
    for (const [name, client] of databases()) {
      for (const values of [
        { ...LONG, state: "awaiting_confirmation", ...ASKED, orders_to_read: 1200, pages_total: 3 },
        { ...LONG, state: "awaiting_confirmation", ...ASKED, answer: "confirmed", answered_at: AT },
        { ...LONG, state: "building", ...ASKED, answer: "confirmed", answered_at: AT, pages_read: 2 },
        { ...LONG, state: "waiting", ...ASKED, answer: "confirmed", answered_at: AT, ...SAVED },
        { ...LONG, state: "cancelled", ...ASKED, answer: "declined", answered_at: AT, cancel_reason: "declined", ended_at: AT },
        { ...LONG, state: "cancelled", ...ASKED, cancel_reason: "no answer in time", ended_at: DAY_LATER },
        { state: "cancelled", cancelled_by: "fixture_member", cancel_reason: "cancelled by the person who started it", ended_at: AT },
        { period_start: "2025-01-01", period_end: "2026-12-01", state: "building" },
        { period_start: "2026-03-01", period_end: "2026-03-01", state: "waiting", ...SAVED },
      ]) {
        expect(await outcome(client, [runRow(values)]), `${name}: ${JSON.stringify(values)}`).toBe("ok");
      }
    }
  });

  it.each([
    ["a period that starts on a day other than the first", { period_start: "2026-01-02" }],
    ["a period that ends on a day other than the first", { period_end: "2026-12-31" }],
    ["a period before 2000-01", { period_start: "1999-12-01", period_end: "2000-06-01" }],
    ["an end before its start", { period_start: "2026-06-01", period_end: "2026-05-01" }],
    ["25 months", { period_start: "2024-12-01", period_end: "2026-12-01" }],
    ["no period", { period_start: null }],
    ["an unknown state", { state: "paused" }],
    ["a question for 12 months", { ...ASKED }],
    ["a window that isn't after the asking", { ...LONG, asked_at: AT, answer_by: AT }],
    ["an asking time with no window", { ...LONG, asked_at: AT }],
    ["a run awaiting confirmation that was never asked", { ...LONG, state: "awaiting_confirmation" }],
    ["an answer with no question", { ...LONG, answer: "confirmed", answered_at: AT }],
    ["an answer with no time", { ...LONG, ...ASKED, answer: "confirmed" }],
    ["an answer other than confirmed or declined", { ...LONG, ...ASKED, answer: "maybe", answered_at: AT }],
    ["a reason on a run that isn't cancelled", { cancel_reason: "no" }],
    ["a person who cancelled on a run that isn't cancelled", { cancelled_by: "fixture_member" }],
    ["a cancelled run with no reason", { state: "cancelled", ended_at: AT }],
    ["a cancelled run with no end time", { state: "cancelled", cancel_reason: "no answer in time" }],
    ["a reason over 200 characters", { state: "cancelled", cancel_reason: "x".repeat(201), ended_at: AT }],
    ["a reason with a control character", { state: "cancelled", cancel_reason: "a\nb", ended_at: AT }],
    ["a canceller ID with a slash", { state: "cancelled", cancelled_by: "a/b", cancel_reason: "no", ended_at: AT }],
    ["a long report saved without a confirmation", { ...LONG, state: "waiting", ...SAVED }],
    ["a long report saved after a refusal", { ...LONG, state: "waiting", ...ASKED, answer: "declined", answered_at: AT, ...SAVED }],
    ["negative orders to read", { orders_to_read: -1 }],
    ["no pages expected", { pages_total: 0 }],
    ["negative pages read", { pages_read: -1 }],
  ])("refuses %s", async (_name, values) => {
    // 23514 is a failed check, 23502 a missing value.
    expect(["23514", "23502"]).toContain(await outcome(shared, [runRow(values)]));
  });
});

describe("migration 0018 on a database that has runs from step 13", () => {
  it("fills each run's period with January and December of its year, then drops the year", async () => {
    const { client, drop } = await scratchDatabase();
    try {
      const before = env.TEST_PG_MIGRATIONS.filter((migration) => migration.name < "0018");
      expect(before.map((migration) => migration.name).at(-1)).toBe("0017_sales_reports.sql");
      await applyMigrations(client, before, () => {});
      await client.query(
        `INSERT INTO public.sales_reports (org_id, run_id, report_year, created_by, request_id, state, step)
         VALUES ('fixture-b', $1, 2025, 'fixture_member', 'test-request', 'building', 'starting')`,
        [RUN],
      );

      // Up to 0018 only: a later step's migration (0019 from step 15) is tested on its own.
      const upTo0018 = env.TEST_PG_MIGRATIONS.filter((migration) => migration.name < "0019");
      const after = await applyMigrations(client, upTo0018, () => {});
      expect(after.applied).toEqual(["0018_report_tasks.sql"]);
      const { rows } = await client.query(
        "SELECT to_char(period_start, 'YYYY-MM-DD') AS period_start, to_char(period_end, 'YYYY-MM-DD') AS period_end, pages_read FROM public.sales_reports",
      );
      expect(rows).toEqual([{ period_start: "2025-01-01", period_end: "2025-12-01", pages_read: 0 }]);
      const year = await client.query(
        "SELECT 1 FROM information_schema.columns WHERE table_name = 'sales_reports' AND column_name = 'report_year'",
      );
      expect(year.rows).toEqual([]);
    } finally {
      await drop();
    }
  });
});
