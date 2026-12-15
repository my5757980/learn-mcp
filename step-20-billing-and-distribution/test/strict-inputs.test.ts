import type { Client } from "@modelcontextprotocol/client";
import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadFixtureCompany } from "./fixtures/sales";
import { call, connectClient } from "./helpers/mcp-client";
import { orderRow, saveTestImport } from "./helpers/imports";
import { ownerClient, uniqueOrgId } from "./helpers/pg";
import { personIn } from "./helpers/tenancy";
import { VALID_ARGUMENTS } from "./helpers/tool-arguments";
import { runRow, saveTestRun, waitingTestRun } from "./helpers/reports";
import { TASKS_EXTENSION } from "../src/tasks/names";

// No tool takes a company or a person as input (FR-005, README prompt 3; research R6). Every input
// schema is a strict object, so an argument the tool doesn't define is refused by the input check,
// with the field named, before any query runs. It is never quietly dropped.
//
// The person is an admin of a company loaded from fixture A, so every tool's valid arguments
// (test/helpers/tool-arguments.ts) succeed, and only the extra field can explain a refusal.

/** The fields a model might add to reach another company or act as another person. */
const EXTRA_FIELDS: [string, string][] = [
  ["org_id", "fixture-b"],
  ["user_id", "someone-else"],
];

let owner: pg.Client;
let client: Client;
let orgId: string;
/** Step 13: the admin's report, saved and waiting for an approval, which no call below may claim. */
let waitingRunId: string;

beforeAll(async () => {
  owner = await ownerClient();
  orgId = uniqueOrgId("strict");
  await loadFixtureCompany(owner, orgId, "A");
  const admin = await personIn(orgId, "admin");
  // Step 12: an import of the admin's own, so get_import_status has one to show (with none it is
  // refused, as its contract says). It is saved as bulk_import_orders saves one, and never sent.
  await saveTestImport(orgId, admin.identity.userId, [orderRow(2, "2026-11-02", "1", "P-2", "1")]);
  // Step 13: a run of the company's, so get_report_status has one to show. It is saved as
  // start_sales_report saves one, and no Workflow is started for it.
  await saveTestRun(orgId, admin.identity.userId, 2026);
  waitingRunId = (await waitingTestRun(orgId, admin.identity.userId, 2025)).runId;
  // Step 14: the client declares Tasks, so generate_sales_report reaches its input check as every other
  // tool does; without them, the gate answers -32021 before it (src/tasks/gate.ts).
  client = await connectClient("modern", { token: admin.token, capabilities: { extensions: { [TASKS_EXTENSION]: {} } } });
});

afterAll(async () => {
  await client.close();
  await owner.end();
});

/** The company's settings rows, counted by the owner, who sees every company. */
async function settingsRows(): Promise<number> {
  return (
    await owner.query<{ n: number }>("SELECT count(*)::int AS n FROM public.company_settings WHERE org_id = $1", [orgId])
  ).rows[0].n;
}

/** The company's orders, counted by the owner, who sees every company. */
async function orderCount(): Promise<number> {
  return (await owner.query<{ n: number }>("SELECT count(*)::int AS n FROM public.orders WHERE org_id = $1", [orgId]))
    .rows[0].n;
}

/** Step 13: the company's report runs, counted by the owner. */
async function runCount(): Promise<number> {
  return (await owner.query<{ n: number }>("SELECT count(*)::int AS n FROM public.sales_reports WHERE org_id = $1", [orgId]))
    .rows[0].n;
}

/** Step 12: the company's imports, counted by the owner. */
async function importCount(): Promise<number> {
  return (await owner.query<{ n: number }>("SELECT count(*)::int AS n FROM public.imports WHERE org_id = $1", [orgId]))
    .rows[0].n;
}

/** Step 10: the company's playbook row and entries, as stored, read by the owner. */
async function storedPlaybook(): Promise<unknown[]> {
  const row = await owner.query("SELECT * FROM public.company_playbooks WHERE org_id = $1", [orgId]);
  const entries = await owner.query(
    "SELECT kind, position, text FROM public.company_playbook_entries WHERE org_id = $1 ORDER BY kind, position",
    [orgId],
  );
  return [row.rows, entries.rows];
}

describe("every tool's input", () => {
  it("covers every tool, and each schema tells the model it allows no other fields", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(Object.keys(VALID_ARGUMENTS).sort());
    for (const tool of tools) expect(tool.inputSchema.additionalProperties, tool.name).toBe(false);
  });

  // create_order, submit_draft, remove_member, bulk_import_orders, start_sales_report,
  // approve_report and generate_sales_report are left out here: a valid call would save an order,
  // remove a person, start an import, start a report run or approve one (and submit_draft with no
  // draft is refused, as is approve_report with a run ID that exists nowhere; and the SDK client
  // refuses generate_sales_report's task handle). Their refusals are below.
  it.each(
    Object.keys(VALID_ARGUMENTS).filter((name) => !["create_order", "submit_draft", "remove_member", "bulk_import_orders", "start_sales_report", "approve_report", "generate_sales_report"].includes(name)),
  )(
    "%s answers with its valid arguments",
    async (name) => {
      const result = await call(client, name, VALID_ARGUMENTS[name]);
      expect(result.isError, `${name}: ${result.text}`).toBe(false);
    },
  );

  it.each(Object.keys(VALID_ARGUMENTS))("%s refuses an org_id or a user_id, and names the field", async (name) => {
    for (const [field, value] of EXTRA_FIELDS) {
      const result = await call(client, name, { ...VALID_ARGUMENTS[name], [field]: value });
      expect(result.isError, `${name} with ${field}`).toBe(true);
      expect(result.text, `${name} with ${field}`).toMatch(new RegExp(`${field}|Unrecognized`));
      expect(result.structured, `${name} with ${field}`).toBeUndefined();
    }
  });

  it("create_order with an extra field saves no order", async () => {
    const before = await orderCount();
    for (const [field, value] of EXTRA_FIELDS) {
      const result = await call(client, "create_order", { ...VALID_ARGUMENTS.create_order, [field]: value });
      expect(result.isError).toBe(true);
    }
    expect(await orderCount()).toBe(before);
  });

  it("invite_member and remove_member with an extra field invite no one and remove no one", async () => {
    const member = await personIn(orgId, "member");
    for (const [field, value] of EXTRA_FIELDS) {
      const invited = await call(client, "invite_member", { email: "extra.field@example.com", [field]: value });
      const removed = await call(client, "remove_member", { email: `${member.identity.userId}@stockroom.test`, [field]: value });
      expect(invited.isError, field).toBe(true);
      expect(removed.isError, field).toBe(true);
    }
    const invitations = await env.DB.prepare("SELECT count(*) AS n FROM invitation WHERE email = 'extra.field@example.com'")
      .first<{ n: number }>();
    expect(invitations?.n).toBe(0);
    const membership = await env.DB.prepare("SELECT role FROM member WHERE userId = ?1 AND organizationId = ?2")
      .bind(member.identity.userId, orgId)
      .first<{ role: string }>();
    expect(membership?.role).toBe("member");
  });

  it("start_sales_report with an extra field saves no run and starts nothing (step 13)", async () => {
    const before = await runCount();
    for (const [field, value] of [...EXTRA_FIELDS, ["role", "admin"]]) {
      const result = await call(client, "start_sales_report", { ...VALID_ARGUMENTS.start_sales_report, [field]: value });
      expect(result.isError, field).toBe(true);
      expect(result.text, field).toMatch(new RegExp(`${field}|Unrecognized`));
    }
    expect(await runCount()).toBe(before);
  });

  it("generate_sales_report with an extra field saves no run and starts nothing (step 14)", async () => {
    const before = await runCount();
    for (const [field, value] of [...EXTRA_FIELDS, ["role", "admin"], ["period", "2026"]]) {
      const result = await call(client, "generate_sales_report", { ...VALID_ARGUMENTS.generate_sales_report, [field]: value });
      expect(result.isError, field).toBe(true);
      expect(result.text, field).toMatch(new RegExp(`${field}|Unrecognized`));
    }
    expect(await runCount()).toBe(before);
  });

  it("approve_report with an extra field claims nothing (step 13)", async () => {
    for (const [field, value] of [...EXTRA_FIELDS, ["approver_id", "someone_else"]]) {
      const result = await call(client, "approve_report", { run_id: waitingRunId, [field]: value });
      expect(result.isError, field).toBe(true);
      expect(result.text, field).toMatch(new RegExp(`${field}|Unrecognized`));
    }
    expect(await runRow(owner, orgId, waitingRunId)).toMatchObject({ state: "waiting", approved_by: null, approved_at: null });
  });

  it("bulk_import_orders with an extra field saves no import and queues nothing (step 12)", async () => {
    const before = await importCount();
    for (const [field, value] of [...EXTRA_FIELDS, ["rows_total", "1"]]) {
      const result = await call(client, "bulk_import_orders", { ...VALID_ARGUMENTS.bulk_import_orders, [field]: value });
      expect(result.isError, field).toBe(true);
      expect(result.text, field).toMatch(new RegExp(`${field}|Unrecognized`));
    }
    expect(await importCount()).toBe(before);
  });

  it("update_company_settings with an extra field saves nothing", async () => {
    const before = await settingsRows();
    for (const [field, value] of EXTRA_FIELDS) {
      const result = await call(client, "update_company_settings", { currency: "EUR", [field]: value });
      expect(result.isError).toBe(true);
    }
    expect(await settingsRows()).toBe(before);
    const settings = await call(client, "get_company_settings");
    expect(settings.structured?.currency).toBe("PKR");
  });

  it.each(["add_to_draft", "view_draft", "clear_draft", "submit_draft"])(
    "%s refuses a field that names a store, and names the field (step 11, FR-004)",
    async (name) => {
      for (const field of ["store", "object_name"]) {
        const result = await call(client, name, { ...VALID_ARGUMENTS[name], [field]: "org:fixture-b:user:someone-else" });
        expect(result.isError, `${name} with ${field}`).toBe(true);
        expect(result.text, `${name} with ${field}`).toMatch(new RegExp(`${field}|Unrecognized`));
        expect(result.structured, `${name} with ${field}`).toBeUndefined();
      }
    },
  );

  it("the draft tools with an extra field change no draft and save no order (step 11)", async () => {
    await call(client, "add_to_draft", { customer_id: 2, lines: [{ product_code: "P-3", quantity: 4 }] });
    const before = await orderCount();
    for (const [field, value] of EXTRA_FIELDS) {
      for (const [name, args] of [
        ["add_to_draft", { customer_id: 1, lines: [{ product_code: "P-3", quantity: 9 }] }],
        ["clear_draft", {}],
        ["submit_draft", {}],
      ] as const) {
        const result = await call(client, name, { ...args, [field]: value });
        expect(result.isError, `${name} with ${field}`).toBe(true);
      }
    }
    expect(await orderCount()).toBe(before);
    expect((await call(client, "view_draft")).structured?.draft).toMatchObject({
      customer: { customer_id: 2 },
      lines: [{ product_code: "P-3", quantity: 4 }],
    });
    await call(client, "clear_draft");
  });

  it("update_company_playbook with an extra field saves nothing", async () => {
    const before = await storedPlaybook();
    for (const [field, value] of EXTRA_FIELDS) {
      const result = await call(client, "update_company_playbook", { product_terms: ["Net 30"], [field]: value });
      expect(result.isError).toBe(true);
      expect(result.text).toContain(field);
    }
    expect(await storedPlaybook()).toEqual(before);
  });
});
