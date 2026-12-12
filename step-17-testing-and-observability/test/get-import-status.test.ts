import type { Client } from "@modelcontextprotocol/client";
import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ImportRow } from "../src/imports/message";
import { FAILED_REASON, NOT_AN_ADMIN, markImportFailed } from "../src/imports/store";
import { todayUtc } from "../src/sales/periods";
import { QUANTITY_ERROR } from "../src/shared/order-rules";
import { userState } from "../src/state/user-state-client";
import { withTenant } from "../src/tenancy/router";
import { IMPORT_NOT_FOUND, NO_IMPORTS } from "../src/tools/get-import-status";
import { deliver, orderRow, saveTestImport } from "./helpers/imports";
import { call, connectClient } from "./helpers/mcp-client";
import { ownerClient, saffronOwnerClient } from "./helpers/pg";
import { type TestPerson, seedPerson, setRole } from "./helpers/seed";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "./helpers/tenancy";

// Step 12: get_import_status (User Story 3; contracts/mcp-tools.md; research R13), in both tiers.
// Imports are saved as bulk_import_orders saves them and their batches delivered to the queue
// handler by the test (test/helpers/imports.ts), so each status is read at a moment the test chose.

/** `count` valid rows for a copy of fixture A, from row 2. */
const validRows = (count: number): ImportRow[] =>
  Array.from({ length: count }, (_, i) => orderRow(i + 2, "2026-09-01", String((i % 3) + 1), `P-${(i % 3) + 1}`, "1"));

/** A start time as the text gives it: "2026-12-09 10:15 UTC". */
const minute = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;

describe.each([
  { tier: "a shared company", make: () => newSharedCompany(), connect: () => ownerClient() },
  { tier: "a dedicated company", make: () => newDedicatedCompany(), connect: () => saffronOwnerClient() },
])("get_import_status in $tier", ({ make, connect }) => {
  let company: NewCompany;
  let owner: pg.Client;
  const opened: Client[] = [];

  beforeAll(async () => {
    company = await make();
    owner = await connect();
  });

  afterAll(async () => {
    for (const client of opened) await client.close().catch(() => {});
    await owner.end();
  });

  async function clientFor(person: TestPerson): Promise<Client> {
    const client = await connectClient("modern", { token: person.token });
    opened.push(client);
    return client;
  }

  /** The import's start and end times as stored, in the tool's format, read by the owner. */
  async function timesOf(importId: string): Promise<{ started_at: string; finished_at: string | null }> {
    const { rows } = await owner.query(
      `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS started_at,
              to_char(finished_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS finished_at
         FROM public.imports WHERE org_id = $1 AND import_id = $2`,
      [company.orgId, importId],
    );
    return rows[0];
  }

  it("shows an import by its ID, and the caller's latest when no ID is given", async () => {
    const person = await personIn(company.orgId, "admin");
    const client = await clientFor(person);
    const first = await saveTestImport(company.orgId, person.identity.userId, validRows(3));
    const second = await saveTestImport(company.orgId, person.identity.userId, validRows(2));

    const byId = await call(client, "get_import_status", { import_id: first.importId });
    expect(byId.isError, byId.text).toBe(false);
    expect(byId.structured).toMatchObject({ import_id: first.importId, rows_total: 3 });
    const latest = await call(client, "get_import_status", {});
    expect(latest.isError, latest.text).toBe(false);
    expect(latest.structured).toMatchObject({ import_id: second.importId, rows_total: 2 });
  });

  it("shows a queued import: no row recorded yet", async () => {
    const person = await personIn(company.orgId, "admin");
    const client = await clientFor(person);
    const { importId } = await saveTestImport(company.orgId, person.identity.userId, validRows(3));
    const { started_at } = await timesOf(importId);

    expect(await call(client, "get_import_status", { import_id: importId })).toEqual({
      isError: false,
      text: `Import \`${importId}\`, started ${minute(started_at)}, is queued: 0 of 3 rows recorded so far. Ask again in a minute.`,
      structured: {
        import_id: importId,
        status: "queued",
        started_at,
        finished_at: null,
        rows_total: 3,
        rows_done: 0,
        rows_failed: 0,
        rows_waiting: 3,
        stop_reason: null,
        failures: [],
        failures_by_reason: [],
      },
    });
  });

  it("shows a running import, then the same import finished, with counts that only grow", async () => {
    const person = await personIn(company.orgId, "admin");
    const client = await clientFor(person);
    const rows = validRows(120);
    rows[2] = orderRow(4, "2026-09-01", "99", "P-1", "1");
    rows[7] = orderRow(9, "2026-09-01", "1", "P-1", "0");
    rows[10] = orderRow(12, "2999-01-05", "1", "P-1", "1");
    const { importId, batches } = await saveTestImport(company.orgId, person.identity.userId, rows);
    const { started_at } = await timesOf(importId);
    const head = `Import \`${importId}\`, started ${minute(started_at)},`;
    const future = `order_date 2999-01-05 is after today (${todayUtc()}, UTC)`;
    const failuresText =
      `Row 4: customer 99 isn't one of this company's customers. Row 9: ${QUANTITY_ERROR}. Row 12: ${future}.`;

    await deliver([batches[0]]);
    const running = await call(client, "get_import_status", { import_id: importId });
    expect(running.text).toBe(
      `${head} is running: 50 of 120 rows recorded so far (47 imported, 3 failed). ${failuresText} Ask again in a minute.`,
    );
    expect(running.structured).toMatchObject({ status: "running", finished_at: null, rows_done: 47, rows_failed: 3, rows_waiting: 70 });

    await deliver([batches[1]]);
    const later = await call(client, "get_import_status", { import_id: importId });
    expect(later.structured).toMatchObject({ status: "running", rows_done: 97, rows_failed: 3, rows_waiting: 20 });

    await deliver([batches[2]]);
    const finished = await call(client, "get_import_status", { import_id: importId });
    const { finished_at } = await timesOf(importId);
    expect(finished_at).not.toBeNull();
    expect(finished).toEqual({
      isError: false,
      text: `${head} has finished: 117 of 120 rows imported, 3 failed. ${failuresText}`,
      structured: {
        import_id: importId,
        status: "finished",
        started_at,
        finished_at,
        rows_total: 120,
        rows_done: 117,
        rows_failed: 3,
        rows_waiting: 0,
        stop_reason: null,
        failures: [
          { row: 4, reason: "customer 99 isn't one of this company's customers" },
          { row: 9, reason: QUANTITY_ERROR },
          { row: 12, reason: future },
        ],
        failures_by_reason: [
          { code: "future_date", count: 1 },
          { code: "quantity", count: 1 },
          { code: "unknown_customer", count: 1 },
        ],
      },
    });
    // Asked again, a finished import gives the same answer.
    expect(await call(client, "get_import_status", { import_id: importId })).toEqual(finished);
  });

  it("shows a stopped import, with its reason, to its starter, who is now only a member", async () => {
    const person = await personIn(company.orgId, "admin");
    const { importId, batches } = await saveTestImport(company.orgId, person.identity.userId, validRows(120));
    await deliver([batches[0]]);
    await setRole(person.identity.userId, company.orgId, "member");
    await deliver([batches[1]]);
    const { started_at } = await timesOf(importId);

    const result = await call(await clientFor(person), "get_import_status", {});
    const listed = Array.from({ length: 10 }, (_, i) => `Row ${52 + i}: ${NOT_AN_ADMIN}`).join(" ");
    expect(result.text).toBe(
      `Import \`${importId}\`, started ${minute(started_at)}, was stopped: ${NOT_AN_ADMIN} 50 rows were imported before ` +
        `it stopped; 70 weren't. ${listed} And 40 more: 40 stopped.`,
    );
    expect(result.structured).toMatchObject({
      import_id: importId,
      status: "stopped",
      finished_at: null,
      rows_done: 50,
      rows_failed: 50,
      rows_waiting: 20,
      stop_reason: NOT_AN_ADMIN,
      failures_by_reason: [{ code: "stopped", count: 50 }],
    });
  });

  it("shows a failed import: it couldn't be queued", async () => {
    const person = await personIn(company.orgId, "admin");
    const client = await clientFor(person);
    const { importId, scope } = await saveTestImport(company.orgId, person.identity.userId, validRows(2));
    await withTenant(scope, env, "write", (db) => markImportFailed(db, importId));
    const { started_at, finished_at } = await timesOf(importId);

    const result = await call(client, "get_import_status", { import_id: importId });
    expect(result.text).toBe(`Import \`${importId}\`, started ${minute(started_at)}, couldn't be queued, so it failed. 0 rows were imported.`);
    expect(result.structured).toMatchObject({
      status: "failed",
      finished_at,
      rows_done: 0,
      rows_failed: 0,
      rows_waiting: 2,
      stop_reason: FAILED_REASON,
      failures: [],
    });
  });

  it("lists the first 10 of 42 failures by row number, then counts the other 32 by reason", async () => {
    const person = await personIn(company.orgId, "admin");
    const client = await clientFor(person);
    const rows = [
      ...Array.from({ length: 10 }, (_, i) => orderRow(i + 2, "2026-09-02", "999", "P-1", "1")),
      ...Array.from({ length: 20 }, (_, i) => orderRow(i + 12, "2026-09-02", "1", "P-404", "1")),
      ...Array.from({ length: 12 }, (_, i) => orderRow(i + 32, "2026-09-02", "1", "P-1", "0")),
      ...Array.from({ length: 8 }, (_, i) => orderRow(i + 44, "2026-09-02", "1", "P-1", "1")),
    ];
    const { importId, batches } = await saveTestImport(company.orgId, person.identity.userId, rows);
    await deliver(batches);
    const { started_at } = await timesOf(importId);

    const result = await call(client, "get_import_status", { import_id: importId });
    const unknown = "customer 999 isn't one of this company's customers";
    const listed = Array.from({ length: 10 }, (_, i) => `Row ${i + 2}: ${unknown}.`).join(" ");
    expect(result.text).toBe(
      `Import \`${importId}\`, started ${minute(started_at)}, has finished: 8 of 50 rows imported, 42 failed. ${listed} ` +
        "And 32 more: 20 unknown product, 12 bad quantity.",
    );
    expect(result.structured).toMatchObject({
      rows_done: 8,
      rows_failed: 42,
      failures: Array.from({ length: 10 }, (_, i) => ({ row: i + 2, reason: unknown })),
      failures_by_reason: [
        { code: "unknown_product", count: 20 },
        { code: "quantity", count: 12 },
        { code: "unknown_customer", count: 10 },
      ],
    });
  });

  it("gives one not-found answer for another person's import, another company's and an unknown ID, and says when there are none", async () => {
    const starter = await personIn(company.orgId, "admin");
    const theirs = await saveTestImport(company.orgId, starter.identity.userId, validRows(1));
    const colleague = await personIn(company.orgId, "admin");
    // Another company in the same database, where the colleague's own person ID started an import:
    // only the company keeps it apart.
    const elsewhere = await make();
    await seedPerson({ userId: colleague.identity.userId, orgId: elsewhere.orgId, role: "admin" });
    const foreign = await saveTestImport(elsewhere.orgId, colleague.identity.userId, validRows(1));

    const client = await clientFor(colleague);
    for (const importId of [theirs.importId, foreign.importId, crypto.randomUUID()]) {
      expect(await call(client, "get_import_status", { import_id: importId })).toEqual({
        isError: true,
        text: IMPORT_NOT_FOUND,
        structured: undefined,
      });
    }
    expect(await call(client, "get_import_status", {})).toEqual({ isError: true, text: NO_IMPORTS, structured: undefined });
  });

  it("isn't counted against the change limit: 21 status calls leave all 20 changes", async () => {
    const person = await personIn(company.orgId, "admin");
    const client = await clientFor(person);
    await saveTestImport(company.orgId, person.identity.userId, validRows(1));
    for (let calls = 0; calls < 21; calls += 1) {
      const result = await call(client, "get_import_status", {});
      expect(result.isError, result.text).toBe(false);
    }
    const slots = userState({ orgId: company.orgId, userId: person.identity.userId });
    for (let change = 0; change < 20; change += 1) expect(await slots.takeWriteSlot()).toEqual({ allowed: true });
    // With every change used up, it still answers.
    const result = await call(client, "get_import_status", {});
    expect(result.isError, result.text).toBe(false);
  });
});
