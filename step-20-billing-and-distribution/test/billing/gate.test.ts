import type { Client } from "@modelcontextprotocol/client";
import { createExecutionContext } from "cloudflare:test";
import { env, withEnv } from "cloudflare:workers";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { type GateEnv, giveBack, takeCredits } from "../../src/billing/gate";
import { plansAddress } from "../../src/billing/links";
import { companyUsage } from "../../src/billing/usage-client";
import worker from "../../src/index";
import { currentMonth } from "../../src/reports/period";
import type { TenantContext } from "../../src/tenant";
import { type LogWatch, watchLogs } from "../helpers/events";
import { withDatabaseDown } from "../helpers/imports";
import { type Send, call, callOnce, connectClient } from "../helpers/mcp-client";
import { uniqueOrgId } from "../helpers/pg";
import { NOT_CHECKED, endPlan, putOnPlan } from "../helpers/plans";
import type { TestPerson } from "../helpers/seed";
import { newDedicatedCompany, newSharedCompany, personIn } from "../helpers/tenancy";
import { auditRows } from "../security/db";

// Step 20: the usage gate (src/billing/gate.ts), checked through real tool calls: the server counts and
// refuses, whatever the client or a screen shows (specs/step-20-billing-and-distribution/spec.md, FR-004
// to FR-008 and the billing test BT-5). Every test makes its own company, on the free plan unless it says
// otherwise, so each begins with 100 credits and nothing used.

const FREE_CREDITS = 100;
const PLANS_PAGE = plansAddress(env);

const opened: Client[] = [];
afterAll(async () => {
  for (const client of opened) await client.close().catch(() => {});
});

/** The company's counter, as the server names it. */
const usageOf = (orgId: string) => companyUsage({ orgId, userId: "anyone" });
const usedBy = async (orgId: string) => (await usageOf(orgId).read()).used;

/** A company on the free plan that has used `used` credits, one of its admins, and a client for them. */
async function freeCompany(used = 0) {
  const { orgId } = await newSharedCompany("A", "free");
  if (used > 0) await usageOf(orgId).spend(used, FREE_CREDITS);
  const admin = await personIn(orgId, "admin");
  return { orgId, admin, client: await clientOf(admin) };
}

async function clientOf(person: TestPerson, send?: Send): Promise<Client> {
  const client = await connectClient("modern", { token: person.token, ...(send === undefined ? {} : { send }) });
  opened.push(client);
  return client;
}

/** The limit's answer, whoever asks and whatever for. */
const LIMIT = /^Monthly limit reached: /;

describe("the monthly limit", () => {
  it("can't be passed by twenty tool calls at once (BT-5)", async () => {
    const { orgId, client } = await freeCompany(90);
    const answers = await Promise.all(Array.from({ length: 20 }, () => callOnce(client, "list_orders", { page_size: 1 })));

    const answered = answers.filter((answer) => !answer.isError);
    const refused = answers.filter((answer) => answer.isError);
    expect(answered).toHaveLength(10);
    expect(refused).toHaveLength(10);
    for (const { text } of refused) expect(text).toMatch(LIMIT);
    expect(await usedBy(orgId)).toBe(FREE_CREDITS);
  });

  it("is shared by everyone in the company, whoever used it", async () => {
    const { orgId, client } = await freeCompany(99);
    const colleague = await clientOf(await personIn(orgId, "member"));
    expect((await callOnce(colleague, "list_orders")).isError).toBe(false);
    expect((await callOnce(client, "list_orders")).text).toMatch(LIMIT);
  });

  it("refuses with what the call needed, when the credits start again, and a link that opens outside the chat", async () => {
    const { client } = await freeCompany(FREE_CREDITS);
    const { isError, text, structured } = await callOnce(client, "list_orders");
    expect(isError).toBe(true);
    expect(structured).toBeUndefined();
    expect(text).toContain("list_orders needs 1 credit, and your company has 0 left of its 100 credits");
    expect(text).toContain("on the Free plan. Nothing was done.");
    expect(text).toMatch(/The credits start again on 1 \w+ \d{4} \(UTC\)\./);
    expect(text.endsWith(`an admin of the company can upgrade, outside this chat: ${PLANS_PAGE}`)).toBe(true);
    // A plain page: nothing in the address says who asked, and it signs nobody in.
    expect(new URL(PLANS_PAGE).search).toBe("");
  });

  it("lets a smaller request through when a bigger one doesn't fit, and takes nothing for the bigger one", async () => {
    const { orgId, client } = await freeCompany(90);
    const year = new Date().getUTCFullYear() - 1;
    const report = await callOnce(client, "start_sales_report", { year });
    expect(report.text).toContain("start_sales_report needs 24 credits, and your company has 10 left");
    expect(report.text).toContain("A smaller request may still fit.");
    expect(await usedBy(orgId)).toBe(90);
    expect((await callOnce(client, "list_orders")).isError).toBe(false);
    expect(await usedBy(orgId)).toBe(91);
  });

  it("leaves what costs nothing open: the plan, the members, and work already paid for", async () => {
    const { client } = await freeCompany(FREE_CREDITS);
    for (const tool of ["get_my_plan", "list_company_members", "list_my_companies"]) {
      expect((await callOnce(client, tool)).isError, tool).toBe(false);
    }
    const status = await callOnce(client, "get_report_status", { run_id: crypto.randomUUID() });
    expect(status.text).not.toMatch(LIMIT);
  });

  it("counts from the very next call after an upgrade, and after a cancellation", async () => {
    const { orgId, client } = await freeCompany(FREE_CREDITS);
    expect((await callOnce(client, "list_orders")).text).toMatch(LIMIT);
    await putOnPlan(orgId, "pro");
    expect((await callOnce(client, "list_orders")).isError).toBe(false);
    await endPlan(orgId);
    expect((await callOnce(client, "list_orders")).text).toMatch(LIMIT);
    // What was used stays used: a new plan isn't a new month.
    expect(await usedBy(orgId)).toBe(FREE_CREDITS + 1);
  });

  it("is the same for a company with a database of its own, whose plan is in the shared one", async () => {
    const { orgId } = await newDedicatedCompany();
    await endPlan(orgId);
    await usageOf(orgId).spend(FREE_CREDITS, FREE_CREDITS);
    const client = await clientOf(await personIn(orgId, "member"));
    expect((await callOnce(client, "list_orders")).text).toMatch(LIMIT);
    await putOnPlan(orgId, "pro");
    expect((await callOnce(client, "list_orders")).isError).toBe(false);
  });
});

describe("what a call costs in the end", () => {
  it("is nothing when the tool failed, refused, or only asked the person, and its price when it did the work", async () => {
    const { orgId, admin, client } = await freeCompany();

    const failed = await callOnce(client, "create_order", { customer_id: 999_999, lines: [{ product_code: "P-1", quantity: 1 }] });
    expect(failed.isError).toBe(true);
    expect(await usedBy(orgId)).toBe(0);

    // An import asks first (step 16). 60 lines cost 2 credits, taken only by the call that imports them.
    const csv = `order_date,customer_id,product_code,quantity\n${"2026-01-05,1,P-1,1\n".repeat(60)}`;
    const asked = await callOnce(client, "bulk_import_orders", { csv });
    expect(asked.text).toContain("Not done yet: this needs the person's confirmation.");
    expect(asked.text).toContain("It uses 2 of your company's 100 credits");
    expect(await usedBy(orgId)).toBe(0);
    expect((await call(client, "bulk_import_orders", { csv })).isError).toBe(false);
    expect(await usedBy(orgId)).toBe(2);

    expect((await callOnce(client, "list_orders")).isError).toBe(false);
    expect(await usedBy(orgId)).toBe(3);

    // The audit log explains the month, call by call (src/security/audit.ts).
    const rows = (await auditRows(orgId, admin.identity.userId)).map(({ tool, outcome, credits }) => ({ tool, outcome, credits }));
    expect(rows).toEqual([
      { tool: "create_order", outcome: "error", credits: 0 },
      { tool: "bulk_import_orders", outcome: "error", credits: 0 },
      { tool: "bulk_import_orders", outcome: "error", credits: 0 },
      { tool: "bulk_import_orders", outcome: "ok", credits: 2 },
      { tool: "list_orders", outcome: "ok", credits: 1 },
    ]);
  });

  it("is nothing for a call the limit refused, and the audit log says which limit", async () => {
    const { orgId, admin, client } = await freeCompany(FREE_CREDITS);
    await callOnce(client, "list_orders");
    expect((await auditRows(orgId, admin.identity.userId)).map(({ tool, outcome, credits }) => ({ tool, outcome, credits }))).toEqual([
      { tool: "list_orders", outcome: "limit_reached", credits: 0 },
    ]);
  });

  it("is nothing for a call whose arguments the tool's schema refuses: it never reaches the gate", async () => {
    const { orgId, client } = await freeCompany();
    expect((await callOnce(client, "list_orders", { page_size: 100_000 })).isError).toBe(true);
    expect((await callOnce(client, "get_my_plan", { org_id: "fixture-a" })).isError).toBe(true);
    expect(await usedBy(orgId)).toBe(0);
  });
});

describe("the gate, when something is broken", () => {
  let logs: LogWatch;
  beforeEach(() => {
    logs = watchLogs();
  });
  afterEach(() => logs.restore());

  const contextOf = (orgId: string): TenantContext => ({
    orgId,
    userId: "person_one",
    role: "member",
    tier: { kind: "shared" },
    requestId: "test-gate",
    clientId: "test-client",
  });

  /** A counter that never answers, as an outage would leave it. */
  const lostCounter = {
    getByName: () => ({
      spend: () => Promise.reject(new Error("Network connection lost: 198.18.0.1")),
      giveBack: () => Promise.reject(new Error("Network connection lost: 198.18.0.1")),
    }),
  } as unknown as GateEnv["COMPANY_USAGE"];

  it.each([
    ["the counter", () => ({ ...env, COMPANY_USAGE: lostCounter }), false],
    ["the plan's database", () => withDatabaseDown("HYPERDRIVE"), true],
  ])("doesn't let a call through when %s can't be reached, and gives a reference to quote", async (_what, broken, inDatabase) => {
    const orgId = uniqueOrgId("gate");
    const gate = await takeCredits(contextOf(orgId), "list_orders", {}, broken());
    if (gate.open) throw new Error("The call should have been refused.");
    expect(gate).toMatchObject({ outcome: "error", answer: { isError: true } });
    const { text } = gate.answer.content[0];
    const ref = NOT_CHECKED.exec(text)?.[1];
    expect(ref, text).toBeDefined();
    expect(text).toContain("so list_orders didn't run");
    expect(await usedBy(orgId)).toBe(0);
    const line = logs.lines().find((one) => one.event === "usage.unreachable");
    expect(line).toMatchObject({ org: orgId, request: "test-gate", ref, tool: "list_orders" });
    // The database's own line, which has the cause, carries the same reference.
    expect(logs.lines().filter((one) => one.event === "db_error" && one.ref === ref)).toHaveLength(inDatabase ? 1 : 0);
    // The kind of error only: its message could hold an address.
    expect(JSON.stringify(logs.lines().filter((one) => one.event === "usage.unreachable"))).not.toContain("198.18");
  });

  it("keeps free tools open when the counter can't be reached", async () => {
    expect(await takeCredits(contextOf(uniqueOrgId("gate")), "list_company_members", {}, { ...env, COMPANY_USAGE: lostCounter })).toEqual({ open: true, charge: null });
  });

  it("refuses a tool that nobody gave a cost", async () => {
    const gate = await takeCredits(contextOf(uniqueOrgId("gate")), "export_everything", {});
    expect(gate).toMatchObject({ open: false, outcome: "error" });
    expect(logs.lines()).toContainEqual(expect.objectContaining({ event: "usage.no_cost", tool: "export_everything" }));
  });

  it("says what a call cost when its credits couldn't be given back", async () => {
    const orgId = uniqueOrgId("gate");
    const ctx = contextOf(orgId);
    const gate = await takeCredits(ctx, "start_sales_report", { year: 2025 });
    if (!gate.open || gate.charge === null) throw new Error("The call should have been charged.");
    expect(gate.charge).toMatchObject({ credits: 24, used: 24, period: currentMonth(new Date()), plan: { id: "free" } });
    expect(await giveBack(ctx, "start_sales_report", gate.charge, { COMPANY_USAGE: lostCounter })).toBe(24);
    expect(logs.lines()).toContainEqual(expect.objectContaining({ event: "usage.not_given_back", org: orgId }));
    expect(await giveBack(ctx, "start_sales_report", gate.charge)).toBe(0);
    expect(await usedBy(orgId)).toBe(0);
  });
});

describe("a deployment that may not show plans (UPGRADE_LINKS is off)", () => {
  /** Requests that reach the Worker with links off, as a ChatGPT listing's deployment has them (DISTRIBUTION.md). */
  const linksOff: Send = (request) => {
    const ctx = createExecutionContext();
    const off: Env = { ...env, UPGRADE_LINKS: "off" };
    return withEnv(off, () => worker.fetch(new Request<unknown, IncomingRequestCfProperties>(request), off, ctx)) as Promise<Response>;
  };

  it("keeps the same limit, and says nothing about plans, prices or a page to upgrade on", async () => {
    const { orgId, admin } = await freeCompany(99);
    const client = await clientOf(admin, linksOff);
    expect((await callOnce(client, "list_orders")).isError).toBe(false);

    const refused = await callOnce(client, "list_orders");
    expect(refused.text).toMatch(LIMIT);
    expect(refused.text).toMatch(/Nothing was done\. The credits start again on 1 \w+ \d{4} \(UTC\)\.$/);
    expect(refused.text).not.toMatch(/plan|upgrade|https?:/i);
    expect(await usedBy(orgId)).toBe(FREE_CREDITS);

    const usage = await callOnce(client, "get_my_plan");
    expect(usage.structured).toEqual({ period: expect.any(String), credits: { used: 100, limit: 100, left: 0 }, resets_on: expect.any(String) });
    expect(usage.text).not.toMatch(/plan|upgrade|\$|https?:/i);
  });

  it("doesn't offer upgrade_plan, and what the server, get_my_plan and its screen say about themselves names no plan either", async () => {
    const { admin } = await freeCompany();
    const client = await clientOf(admin, linksOff);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).not.toContain("upgrade_plan");
    const { resources } = await client.listResources();
    const shown = [tools.find((tool) => tool.name === "get_my_plan"), resources.find((resource) => resource.name === "plan-usage")];
    expect(shown).not.toContain(undefined);
    const introduction = client.getInstructions();
    expect(introduction).toContain("credits");
    // Everything but the two identifiers: the introduction, titles, descriptions, the output's fields and their values.
    const said = JSON.stringify([introduction, shown]).replaceAll("get_my_plan", "").replaceAll("plan-usage", "");
    expect(said).not.toMatch(/plan|price|upgrade|\bpro\b|\bteam\b|dollar/i);
  });
});
