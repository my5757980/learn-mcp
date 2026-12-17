import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inRolledBackTransaction, ownerClient, saffronOwnerClient } from "../helpers/pg";

// Migration 0019 (specs/step-15-events/data-model.md): the outbox and event log, event_outbox, and each
// company's counter, event_sequences, in every tenant database. connector-role.test.ts checks the
// connector role's rights on them, and row-level-security.test.ts that no company reaches another's.
// Every attempt runs as the owner, which bypasses the rules, in its own rolled-back transaction.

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

const KEY = "sales.threshold_reached:2026-12:500000.00";
const AT = "2026-12-10T10:00:00Z";

/** An INSERT into one of the two tables, with the values given. */
function insert(table: "event_outbox" | "event_sequences", row: Record<string, unknown>): [string, unknown[]] {
  const columns = Object.keys(row);
  return [
    `INSERT INTO public.${table} (${columns.join(", ")}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")})`,
    Object.values(row),
  ];
}

/** fixture-b's order.created event number 1, with the values given. Every column not named takes a valid value. */
function eventRow(values: Record<string, unknown> = {}): [string, unknown[]] {
  return insert("event_outbox", {
    org_id: "fixture-b",
    seq: 1,
    name: "order.created",
    data: JSON.stringify({ order_id: 7 }),
    created_by: "fixture_member",
    request_id: "test-request",
    ...values,
  });
}

/** The threshold event, with its key. */
const THRESHOLD = { name: "sales.threshold_reached", dedup_key: KEY };

/** The SQLSTATE of the last statement, or "ok". */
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

describe("migration 0019, in every tenant database", () => {
  it("creates event_outbox with its columns", async () => {
    for (const [name, client] of databases()) {
      const { rows } = await client.query(
        `SELECT column_name AS name, data_type AS type, is_nullable AS nullable, column_default AS fallback
           FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'event_outbox' ORDER BY ordinal_position`,
      );
      expect(rows, name).toEqual([
        { name: "org_id", type: "text", nullable: "NO", fallback: null },
        { name: "seq", type: "bigint", nullable: "NO", fallback: null },
        { name: "event_id", type: "uuid", nullable: "NO", fallback: "gen_random_uuid()" },
        { name: "name", type: "text", nullable: "NO", fallback: null },
        { name: "data", type: "jsonb", nullable: "NO", fallback: null },
        { name: "dedup_key", type: "text", nullable: "YES", fallback: null },
        { name: "created_by", type: "text", nullable: "NO", fallback: null },
        { name: "request_id", type: "text", nullable: "NO", fallback: null },
        { name: "occurred_at", type: "timestamp with time zone", nullable: "NO", fallback: "now()" },
        { name: "published_at", type: "timestamp with time zone", nullable: "YES", fallback: null },
        { name: "set_aside_at", type: "timestamp with time zone", nullable: "YES", fallback: null },
        { name: "set_aside_reason", type: "text", nullable: "YES", fallback: null },
      ]);
    }
  });

  it("creates event_sequences with its columns", async () => {
    for (const [name, client] of databases()) {
      const { rows } = await client.query(
        `SELECT column_name AS name, data_type AS type, is_nullable AS nullable, column_default AS fallback
           FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'event_sequences' ORDER BY ordinal_position`,
      );
      expect(rows, name).toEqual([
        { name: "org_id", type: "text", nullable: "NO", fallback: null },
        { name: "last_seq", type: "bigint", nullable: "NO", fallback: null },
      ]);
    }
  });

  it("accepts each kind of event, and fills in its ID and time", async () => {
    for (const [name, client] of databases()) {
      for (const values of [
        {},
        { ...THRESHOLD },
        { published_at: AT },
        { set_aside_at: AT, set_aside_reason: "delivery gave up after 5 tries" },
        { set_aside_at: AT, set_aside_reason: "x".repeat(200) },
        { data: JSON.stringify({ text: "y".repeat(1500) }) },
        { seq: 9007199254740991 },
      ]) {
        expect(await outcome(client, [eventRow(values)]), `${name}: ${JSON.stringify(values).slice(0, 80)}`).toBe("ok");
      }
      const filled = await inRolledBackTransaction(client, async () => {
        const [text, values] = eventRow();
        await client.query(text, values);
        const { rows } = await client.query<{ id_kind: string; recent: boolean }>(
          "SELECT pg_typeof(event_id)::text AS id_kind, occurred_at > now() - interval '1 minute' AS recent FROM public.event_outbox WHERE org_id = 'fixture-b' AND seq = 1",
        );
        return rows;
      });
      expect(filled, name).toEqual([{ id_kind: "uuid", recent: true }]);
    }
  });

  it("refuses an event the checks rule out", async () => {
    const refused: [string, Record<string, unknown>, string][] = [
      ["an unknown name", { name: "order.deleted" }, "23514"],
      ["a threshold event without its key", { name: "sales.threshold_reached" }, "23514"],
      ["an order event with a key", { dedup_key: KEY }, "23514"],
      ["a set-aside time without a reason", { set_aside_at: AT }, "23514"],
      ["a reason without a set-aside time", { set_aside_reason: "gave up" }, "23514"],
      ["a reason of 201 characters", { set_aside_at: AT, set_aside_reason: "x".repeat(201) }, "23514"],
      ["data that is a list", { data: JSON.stringify([1, 2]) }, "23514"],
      ["data that is text", { data: JSON.stringify("an order") }, "23514"],
      ["data that is null", { data: "null" }, "23514"],
      ["data of more than 2 KB", { data: JSON.stringify({ text: "z".repeat(3000) }) }, "23514"],
      ["number 0", { seq: 0 }, "23514"],
      ["a company ID with a space", { org_id: "fixture b" }, "23514"],
      ["a company ID of 65 characters", { org_id: "a".repeat(65) }, "23514"],
      ["no data", { data: null }, "23502"],
      ["no person", { created_by: null }, "23502"],
      ["no request", { request_id: null }, "23502"],
    ];
    for (const [name, client] of databases()) {
      for (const [label, values, code] of refused) {
        expect(await outcome(client, [eventRow(values)]), `${name}: ${label}`).toBe(code);
      }
    }
  });

  it("refuses a counter below 1 or with a bad company ID", async () => {
    for (const [name, client] of databases()) {
      expect(await outcome(client, [insert("event_sequences", { org_id: "fixture-b", last_seq: 1 })]), name).toBe("ok");
      expect(await outcome(client, [insert("event_sequences", { org_id: "fixture-b", last_seq: 0 })]), name).toBe("23514");
      expect(await outcome(client, [insert("event_sequences", { org_id: "fixture b", last_seq: 1 })]), name).toBe("23514");
      expect(await outcome(client, [insert("event_sequences", { org_id: "fixture-b", last_seq: null })]), name).toBe("23502");
    }
  });

  it("numbers events per company, once each", async () => {
    for (const [name, client] of databases()) {
      expect(await outcome(client, [eventRow(), eventRow()]), `${name}: the same number twice`).toBe("23505");
      expect(await outcome(client, [eventRow(), eventRow({ org_id: "fixture-a" })]), `${name}: one number in two companies`).toBe("ok");
      expect(await outcome(client, [eventRow(), eventRow({ seq: 2 })]), `${name}: two numbers`).toBe("ok");
    }
  });

  it("keeps each event ID once per company", async () => {
    const id = "00000000-0000-4000-8000-000000000515";
    for (const [name, client] of databases()) {
      expect(await outcome(client, [eventRow({ event_id: id }), eventRow({ seq: 2, event_id: id })]), name).toBe("23505");
    }
  });

  it("raises the threshold event once per key, while order events have no key to clash", async () => {
    for (const [name, client] of databases()) {
      expect(await outcome(client, [eventRow(THRESHOLD), eventRow({ ...THRESHOLD, seq: 2 })]), `${name}: one key twice`).toBe("23505");
      expect(
        await outcome(client, [eventRow(THRESHOLD), eventRow({ ...THRESHOLD, org_id: "fixture-a" })]),
        `${name}: one key in two companies`,
      ).toBe("ok");
      expect(
        await outcome(client, [eventRow(THRESHOLD), eventRow({ name: "sales.threshold_reached", dedup_key: "sales.threshold_reached:2026-12:600000.00", seq: 2 })]),
        `${name}: a new target in the same month`,
      ).toBe("ok");
      expect(await outcome(client, [eventRow(), eventRow({ seq: 2 }), eventRow({ seq: 3 })]), `${name}: order events`).toBe("ok");
    }
  });

  it("has exactly the keys planned", async () => {
    for (const [name, client] of databases()) {
      const { rows } = await client.query(
        `SELECT c.conrelid::regclass::text AS table_name, c.contype AS type,
                array_to_string(array(SELECT a.attname FROM unnest(c.conkey) WITH ORDINALITY AS k(attnum, position)
                  JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum ORDER BY k.position), ',') AS columns
           FROM pg_constraint c
          WHERE c.conrelid IN ('public.event_outbox'::regclass, 'public.event_sequences'::regclass) AND c.contype IN ('p', 'u', 'f')
          ORDER BY 1, 2, 3`,
      );
      expect(rows, name).toEqual([
        { table_name: "event_outbox", type: "p", columns: "org_id,seq" },
        { table_name: "event_outbox", type: "u", columns: "org_id,dedup_key" },
        { table_name: "event_outbox", type: "u", columns: "org_id,event_id" },
        { table_name: "event_sequences", type: "p", columns: "org_id" },
      ]);
    }
  });

  it("indexes the waiting events for the relay, and every event by time for the purge", async () => {
    for (const [name, client] of databases()) {
      const { rows } = await client.query<{ definition: string }>(
        `SELECT pg_get_indexdef(indexrelid) AS definition FROM pg_index
          WHERE indrelid = 'public.event_outbox'::regclass AND NOT indisunique ORDER BY 1`,
      );
      expect(rows.map((row) => row.definition), name).toEqual([
        expect.stringMatching(/\(org_id, occurred_at\)$/),
        expect.stringMatching(/\(org_id, occurred_at\) WHERE \(\(published_at IS NULL\) AND \(set_aside_at IS NULL\)\)$/),
      ]);
    }
  });

  it("enables and forces row-level security on both, with company_rows on each and expired_only on deletes", async () => {
    const companyTest = "(org_id = current_setting('app.tenant_id'::text, true))";
    for (const [name, client] of databases()) {
      const settings = await client.query(
        `SELECT relname AS table_name, relrowsecurity AS enabled, relforcerowsecurity AS forced FROM pg_class
          WHERE oid IN ('public.event_outbox'::regclass, 'public.event_sequences'::regclass) ORDER BY 1`,
      );
      expect(settings.rows, name).toEqual([
        { table_name: "event_outbox", enabled: true, forced: true },
        { table_name: "event_sequences", enabled: true, forced: true },
      ]);
      const policies = await client.query(
        `SELECT tablename AS table_name, policyname, permissive, roles::text[] AS roles, cmd, qual, with_check
           FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('event_outbox', 'event_sequences') ORDER BY 1, 2`,
      );
      const company = { policyname: "company_rows", permissive: "PERMISSIVE", roles: ["public"], cmd: "ALL", qual: companyTest, with_check: companyTest };
      expect(policies.rows, name).toEqual([
        { table_name: "event_outbox", ...company },
        {
          table_name: "event_outbox",
          policyname: "expired_only",
          permissive: "RESTRICTIVE",
          roles: ["public"],
          cmd: "DELETE",
          qual: "(occurred_at < (now() - '30 days'::interval))",
          with_check: null,
        },
        { table_name: "event_sequences", ...company },
      ]);
    }
  });

  it("takes TRUNCATE from the owner, which row-level security doesn't cover", async () => {
    for (const [name, client] of databases()) {
      const { rows } = await client.query(
        `SELECT has_table_privilege(current_user, 'public.event_outbox', 'TRUNCATE') AS outbox,
                has_table_privilege(current_user, 'public.event_sequences', 'TRUNCATE') AS sequences`,
      );
      expect(rows[0], name).toEqual({ outbox: false, sequences: false });
    }
  });

  it("describes both tables for describe_schema", async () => {
    for (const [name, client] of databases()) {
      const { rows } = await client.query<{ outbox: string | null; sequences: string | null }>(
        `SELECT obj_description('public.event_outbox'::regclass, 'pg_class') AS outbox,
                obj_description('public.event_sequences'::regclass, 'pg_class') AS sequences`,
      );
      expect(rows[0]?.outbox, name).toMatch(/event/i);
      expect(rows[0]?.sequences, name).toMatch(/number/i);
    }
  });
});
