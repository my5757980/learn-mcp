import type { Client } from "@modelcontextprotocol/client";
import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resolveTier } from "../src/tenancy/tier";
import type { TenantContext } from "../src/tenant";
import { startImport } from "../src/tools/bulk-import-orders";
import { call, connectClient } from "./helpers/mcp-client";
import { ownerClient, saffronOwnerClient } from "./helpers/pg";
import type { TestPerson } from "./helpers/seed";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "./helpers/tenancy";

// bulk_import_orders (specs/step-12-queues/contracts/mcp-tools.md; research R5, R6), called through a
// real MCP client, in both tiers. A valid call sends its batches to the local queue, whose broker runs
// this Worker's queue handler in the background, so every import this file starts is waited for
// before the file ends: no background write may run into another test file (research R15).

const HEADER = "order_date,customer_id,product_code,quantity";

/** A CSV of `count` valid rows for fixture A (customers 1 to 3, products P-1 to P-3). */
function validCsv(count: number): string {
  const rows = Array.from({ length: count }, (_, i) => `2026-10-${String((i % 28) + 1).padStart(2, "0")},${(i % 3) + 1},P-${(i % 3) + 1},1`);
  return [HEADER, ...rows].join("\n");
}

const opened: Client[] = [];
/** Every import this file started for real, with the owner that can see it. */
const started: { owner: pg.Client; orgId: string; importId: string }[] = [];
const owners: pg.Client[] = [];

/** A client for the person, closed when the file ends. */
async function clientFor(person: TestPerson): Promise<Client> {
  const client = await connectClient("modern", { token: person.token });
  opened.push(client);
  return client;
}

/** The import's row, as the owner sees it. */
async function importRow(owner: pg.Client, orgId: string, importId: string) {
  const { rows } = await owner.query(
    `SELECT status, created_by, request_id, rows_total, batches_total, stop_reason, finished_at
       FROM public.imports WHERE org_id = $1 AND import_id = $2`,
    [orgId, importId],
  );
  return rows[0] as
    | { status: string; created_by: string; request_id: string; rows_total: number; batches_total: number; stop_reason: string | null; finished_at: Date | null }
    | undefined;
}

async function importCount(owner: pg.Client, orgId: string): Promise<number> {
  return (await owner.query("SELECT count(*)::int AS n FROM public.imports WHERE org_id = $1", [orgId])).rows[0].n;
}

/** Waits until the import has an end time, as the local queue finishes it. */
async function waitForEnd(owner: pg.Client, orgId: string, importId: string): Promise<void> {
  await vi.waitUntil(async () => (await importRow(owner, orgId, importId))?.finished_at != null, { timeout: 60_000, interval: 250 });
}

afterAll(async () => {
  // Every import started here ends before the file does, so its orders are written now, not during
  // another file's tests.
  for (const { owner, orgId, importId } of started) await waitForEnd(owner, orgId, importId);
  for (const client of opened) await client.close().catch(() => {});
  for (const owner of owners) await owner.end().catch(() => {});
}, 120_000);

describe.each([
  { tier: "a shared company", make: () => newSharedCompany(), connect: () => ownerClient() },
  { tier: "a dedicated company", make: () => newDedicatedCompany(), connect: () => saffronOwnerClient() },
])("bulk_import_orders in $tier (User Story 1)", ({ make, connect }) => {
  let company: NewCompany;
  let owner: pg.Client;
  let admin: TestPerson;
  let client: Client;

  beforeAll(async () => {
    company = await make();
    owner = await connect();
    owners.push(owner);
    admin = await personIn(company.orgId, "admin");
    client = await clientFor(admin);
  });

  /** Calls the tool as the admin; a started import is remembered, to be waited for. */
  async function importAsAdmin(csv: string) {
    const result = await call(client, "bulk_import_orders", { csv });
    const importId = result.structured?.import_id;
    if (typeof importId === "string") started.push({ owner, orgId: company.orgId, importId });
    return result;
  }

  it("starts an admin's import at once, with its ID, rows and batches, and saves it as queued", async () => {
    const result = await importAsAdmin(validCsv(120));
    expect(result.isError, result.text).toBe(false);
    const importId = result.structured?.import_id as string;
    expect(result.structured).toEqual({ import_id: importId, status: "queued", rows_queued: 120, batches: 3 });
    expect(result.text).toBe(
      `Import \`${importId}\` started: 120 rows queued in 3 batches. The orders are written in the background, usually ` +
        "within a minute. Ask for its progress with get_import_status.",
    );
    const saved = await importRow(owner, company.orgId, importId);
    // The local queue may already have taken a batch: the state is queued unless it has.
    expect(saved?.status).toMatch(/^(queued|running|finished)$/);
    expect(saved).toMatchObject({ created_by: admin.identity.userId, rows_total: 120, batches_total: 3, stop_reason: null });
    expect(saved?.request_id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("says 1 row in 1 batch, in the singular", async () => {
    const result = await importAsAdmin(validCsv(1));
    expect(result.text).toMatch(/^Import `[0-9a-f-]{36}` started: 1 row queued in 1 batch\. /);
    expect(result.structured).toMatchObject({ rows_queued: 1, batches: 1 });
  });

  it("answers a 1,000-row import in under 5 seconds (SC-001)", async () => {
    const begun = Date.now();
    const result = await importAsAdmin(validCsv(1000));
    expect(Date.now() - begun).toBeLessThan(5_000);
    expect(result.structured).toMatchObject({ status: "queued", rows_queued: 1000, batches: 20 });
  });

  it.each([
    [
      "a wrong header",
      "order_date,customer,product_code,quantity\n2026-11-02,1,P-2,1",
      "The CSV's first line must name the four columns order_date, customer_id, product_code and quantity, once each, " +
        "in any order. Its first line is: `order_date,customer,product_code,quantity`",
    ],
    ["no rows", `${HEADER}\n`, "The CSV has a header but no rows. Add one row per order under it."],
    ["1,001 rows", validCsv(1001), "The CSV has 1,001 rows; one import takes at most 1,000. Split the file and import each part."],
  ])("refuses %s with the contract's text, saving nothing", async (_name, csv, text) => {
    const before = await importCount(owner, company.orgId);
    const result = await importAsAdmin(csv);
    expect(result).toMatchObject({ isError: true, text, structured: undefined });
    expect(await importCount(owner, company.orgId)).toBe(before);
  });

  it("refuses batches too large for one send, saving nothing", async () => {
    // 1,000 rows of four 23-character values, each character three bytes in UTF-8: under the 100,000
    // characters and no value over 100, but about 350 KB of batches.
    const value = String.fromCodePoint(0x4e16).repeat(23);
    const csv = [HEADER, ...Array.from({ length: 1000 }, () => `${value},${value},${value},${value}`)].join("\n");
    const before = await importCount(owner, company.orgId);
    const result = await importAsAdmin(csv);
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(
      /^The CSV is too large to queue in one go \((\d{3}) KB of batches; the most is 250 KB\), because some values are very long\. Split the file and import each part\.$/,
    );
    expect(Number(/\((\d+) KB/.exec(result.text)?.[1])).toBeGreaterThan(250);
    expect(await importCount(owner, company.orgId)).toBe(before);
  });

  it("refuses a member with the admin refusal, saving nothing", async () => {
    const member = await clientFor(await personIn(company.orgId, "member"));
    const before = await importCount(owner, company.orgId);
    const result = await call(member, "bulk_import_orders", { csv: validCsv(2) });
    expect(result).toMatchObject({
      isError: true,
      text: "Only company admins can import orders. Your role in this company is member.",
      structured: undefined,
    });
    expect(await importCount(owner, company.orgId)).toBe(before);
  });

  it("checks the step 11 limit first: over it, even a member gets the limit refusal", async () => {
    const member = await clientFor(await personIn(company.orgId, "member"));
    for (let index = 0; index < 20; index += 1) expect((await call(member, "clear_draft")).isError).toBe(false);
    const result = await call(member, "bulk_import_orders", { csv: validCsv(2) });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/^Too many changes: you can make 20 changes a minute/);
  });

  it("marks the import failed when its batches can't be sent, and says to check its status", async () => {
    const requestId = crypto.randomUUID();
    const ctx: TenantContext = {
      orgId: company.orgId,
      userId: admin.identity.userId,
      role: "admin",
      tier: await resolveTier(env, { orgId: company.orgId, requestId }),
      requestId,
      clientId: "test-client",
    };
    const before = await importCount(owner, company.orgId);
    const result = await startImport(ctx, env, validCsv(3), async () => {
      throw new Error("Queue send failed (test)");
    });
    expect(result.isError).toBe(true);
    const importId = /^Import `([0-9a-f-]{36})`/.exec(result.content[0].text)?.[1] as string;
    expect(result.content[0].text).toBe(
      `Import \`${importId}\` couldn't be queued, so it was marked failed. Check get_import_status for it before you try ` +
        "again: it shows any rows that were imported anyway.",
    );
    expect(await importCount(owner, company.orgId)).toBe(before + 1);
    const saved = await importRow(owner, company.orgId, importId);
    expect(saved).toMatchObject({ status: "failed", stop_reason: "The import couldn't be queued.", rows_total: 3 });
    expect(saved?.finished_at).toBeInstanceOf(Date);
  });
});

describe("end to end (User Story 1)", () => {
  it("an import started through the tool is finished by this Worker's own queue consumer", async () => {
    const company = await newSharedCompany();
    const owner = await ownerClient();
    owners.push(owner);
    const admin = await clientFor(await personIn(company.orgId, "admin"));
    const result = await call(admin, "bulk_import_orders", { csv: validCsv(120) });
    const importId = result.structured?.import_id as string;
    started.push({ owner, orgId: company.orgId, importId });

    await waitForEnd(owner, company.orgId, importId);
    expect(await importRow(owner, company.orgId, importId)).toMatchObject({ status: "finished", rows_total: 120 });
    const { rows } = await owner.query(
      `SELECT count(*)::int AS rows, count(*) FILTER (WHERE outcome = 'done')::int AS done,
              count(DISTINCT order_id)::int AS orders
         FROM public.import_rows WHERE org_id = $1 AND import_id = $2`,
      [company.orgId, importId],
    );
    expect(rows[0]).toEqual({ rows: 120, done: 120, orders: 120 });
  }, 90_000);
});
