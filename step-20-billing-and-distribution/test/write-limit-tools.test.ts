import type { Client } from "@modelcontextprotocol/client";
import { env } from "cloudflare:workers";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { UserState } from "../src/state/user-state";
import type { TenantContext } from "../src/tenant";
import { refuseOverLimit } from "../src/tools/write-limit";
import { orderRow, saveTestImport } from "./helpers/imports";
import { call, connectClient } from "./helpers/mcp-client";
import { ownerClient, saffronOwnerClient, uniqueOrgId } from "./helpers/pg";
import { type TestPerson, seedPerson } from "./helpers/seed";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "./helpers/tenancy";
import { VALID_ARGUMENTS } from "./helpers/tool-arguments";
import { saveTestRun } from "./helpers/reports";
import { TASKS_EXTENSION } from "../src/tasks/names";

// Step 11: the change limit on every write tool (FR-015 to FR-019, SC-003; contracts/mcp-tools.md,
// research R5 and R6). Made-up people in companies made for this file, in both tiers. Each test
// uses new people, so each starts with all 20 changes free.

const LIMIT_TEXT =
  /^Too many changes: you can make 20 changes a minute, and you have made 20 in the last minute\. Nothing was changed\. Try again in (\d+) seconds?\.$/;

/**
 * The tools that change something, whose readOnlyHint is false (research R6; step 12 adds
 * bulk_import_orders, step 13 start_sales_report and approve_report, step 14 generate_sales_report,
 * step 20 upgrade_plan).
 */
const WRITE_TOOLS = [
  "add_policy_document",
  "add_to_draft",
  "approve_report",
  "bulk_import_orders",
  "clear_draft",
  "create_order",
  "generate_sales_report",
  "invite_member",
  "remove_member",
  "start_sales_report",
  "submit_draft",
  "update_company_playbook",
  "update_company_settings",
  "upgrade_plan",
];

/** The wait a limit refusal gives, after checking its words: from 1 to 60, "second" for 1. */
function waitIn(text: string): number {
  const match = LIMIT_TEXT.exec(text);
  expect(match, text).not.toBeNull();
  const seconds = Number(match?.[1]);
  expect(seconds, text).toBeGreaterThanOrEqual(1);
  expect(seconds, text).toBeLessThanOrEqual(60);
  expect(text.endsWith(seconds === 1 ? "in 1 second." : `in ${seconds} seconds.`), text).toBe(true);
  return seconds;
}

const opened: Client[] = [];

/**
 * A client connected as `person`. Step 14: it declares Tasks, so generate_sales_report reaches the
 * change limit as every other write tool does; without them, the gate answers -32021 first.
 */
async function clientFor(person: TestPerson): Promise<Client> {
  const client = await connectClient("modern", { token: person.token, capabilities: { extensions: { [TASKS_EXTENSION]: {} } } });
  opened.push(client);
  return client;
}

/** Uses up a person's 20 changes with clear_draft, the cheapest write: no draft, no query. */
async function useUpLimit(client: Client): Promise<void> {
  for (let index = 0; index < 20; index += 1) {
    const result = await call(client, "clear_draft");
    expect(result.isError, `change ${index + 1}: ${result.text}`).toBe(false);
  }
}

afterAll(async () => {
  for (const client of opened) await client.close().catch(() => {});
});

describe.each([
  { tier: "a shared company", make: () => newSharedCompany(), openOwner: () => ownerClient() },
  { tier: "a dedicated company", make: () => newDedicatedCompany(), openOwner: () => saffronOwnerClient() },
])("the change limit in $tier (User Story 4)", ({ make, openOwner }) => {
  let company: NewCompany;
  let owner: Awaited<ReturnType<typeof ownerClient>>;

  beforeAll(async () => {
    company = await make();
    owner = await openOwner();
  });

  afterAll(async () => {
    await owner.end();
  });

  /** What a write tool could change in the company: its rows in each business table, and its invitations. */
  async function whatCouldChange(): Promise<Record<string, number>> {
    const counts: Record<string, number> = {};
    // The table names are constants of this test, never input.
    // Step 12 adds the imports bulk_import_orders saves, and step 13 the runs start_sales_report saves.
    for (const table of ["orders", "company_settings", "company_playbooks", "policy_documents", "imports", "sales_reports"]) {
      const { rows } = await owner.query<{ n: number }>(`SELECT count(*)::int AS n FROM public.${table} WHERE org_id = $1`, [
        company.orgId,
      ]);
      counts[table] = rows[0].n;
    }
    const invitations = await env.DB.prepare("SELECT count(*) AS n FROM invitation WHERE organizationId = ?1")
      .bind(company.orgId)
      .first<{ n: number }>();
    counts.invitations = invitations?.n ?? -1;
    return counts;
  }

  it("accepts exactly 20 of 25 simultaneous changes by one person, and tells the rest how long to wait (SC-003)", async () => {
    const rep = await clientFor(await personIn(company.orgId, "member"));
    const results = await Promise.all(Array.from({ length: 25 }, () => call(rep, "add_to_draft", { customer_id: 1 })));

    const accepted = results.filter((result) => !result.isError);
    const refused = results.filter((result) => result.isError);
    expect(accepted, JSON.stringify(refused.map((result) => result.text))).toHaveLength(20);
    expect(refused).toHaveLength(5);
    for (const result of refused) {
      waitIn(result.text);
      expect(result.structured).toBeUndefined();
    }
  });

  it("refuses every write tool once the limit is used up, changing nothing, and every read-only tool still answers", async () => {
    const admin = await personIn(company.orgId, "admin");
    const bystander = await personIn(company.orgId, "member");
    const client = await clientFor(admin);
    // Step 12: an import of the admin's own, so get_import_status has one to show among the read-only
    // tools. It is saved as bulk_import_orders saves one, so it uses none of the 20 changes, and never sent.
    await saveTestImport(company.orgId, admin.identity.userId, [orderRow(2, "2026-11-02", "1", "P-2", "1")]);
    // Step 13: a run, so get_report_status has one to show; saved as start_sales_report saves one, no Workflow started.
    await saveTestRun(company.orgId, admin.identity.userId, 2026);
    const { tools } = await client.listTools();
    expect(tools.filter((tool) => tool.annotations?.readOnlyHint === false).map((tool) => tool.name).sort()).toEqual(WRITE_TOOLS);

    await useUpLimit(client);
    const before = await whatCouldChange();
    // The write tools first, while the 20 changes are certainly still within the minute. An admin
    // calls them with valid arguments, so only the limit can explain a refusal.
    for (const name of WRITE_TOOLS) {
      const args = name === "remove_member" ? { email: `${bystander.identity.userId}@stockroom.test` } : VALID_ARGUMENTS[name];
      const result = await call(client, name, args);
      expect(result.isError, name).toBe(true);
      waitIn(result.text);
      expect(result.structured, name).toBeUndefined();
    }
    expect(await whatCouldChange()).toEqual(before);
    const membership = await env.DB.prepare("SELECT role FROM member WHERE userId = ?1 AND organizationId = ?2")
      .bind(bystander.identity.userId, company.orgId)
      .first<{ role: string }>();
    expect(membership?.role).toBe("member");

    for (const tool of tools.filter((listed) => listed.annotations?.readOnlyHint !== false)) {
      const result = await call(client, tool.name, VALID_ARGUMENTS[tool.name]);
      expect(result.isError, `${tool.name}: ${result.text}`).toBe(false);
    }
    expect((await call(client, "view_draft")).text).toBe("The draft is empty.");
    // About 55 calls in a row. Since step 20 each paid one also reads the company's plan, on a database
    // connection of its own, so on a slow laptop the whole test needs more than the usual 20 seconds.
  }, 60_000);

  it("leaves another person in the company, and the same person in another company, free to change things", async () => {
    const userId = uniqueOrgId("limited");
    const here = await clientFor(await seedPerson({ userId, orgId: company.orgId, role: "member" }));
    await useUpLimit(here);
    waitIn((await call(here, "clear_draft")).text);

    const colleague = await clientFor(await personIn(company.orgId, "member"));
    const colleagues = await call(colleague, "add_to_draft", { customer_id: 1 });
    expect(colleagues.isError, colleagues.text).toBe(false);

    const elsewhere = await newSharedCompany();
    const there = await clientFor(await seedPerson({ userId, orgId: elsewhere.orgId, role: "member" }));
    const theirs = await call(there, "add_to_draft", { customer_id: 1 });
    expect(theirs.isError, theirs.text).toBe(false);
  });

  it("doesn't count a call that the input check refuses", async () => {
    const rep = await clientFor(await personIn(company.orgId, "member"));
    for (let index = 0; index < 19; index += 1) await call(rep, "clear_draft");
    for (const args of [{ customer_id: "one" }, { lines: [] }, {}, { customer_id: 1, org_id: "fixture-b" }]) {
      const result = await call(rep, "add_to_draft", args);
      expect(result.isError, JSON.stringify(args)).toBe(true);
      expect(result.text, JSON.stringify(args)).not.toMatch(LIMIT_TEXT);
    }
    const twentieth = await call(rep, "clear_draft");
    expect(twentieth.isError, twentieth.text).toBe(false);
    waitIn((await call(rep, "clear_draft")).text);
  });
});

describe("refuseOverLimit (research R6, FR-019)", () => {
  /** A tenant context for a new made-up person: only the company, the person and the request matter here. */
  const contextFor = (userId: string) =>
    ({ orgId: "fixture-a", userId, role: "member", requestId: "test-request", clientId: "test" }) as unknown as TenantContext;

  it("lets a change go ahead while a slot is free", async () => {
    expect(await refuseOverLimit(contextFor(uniqueOrgId("person")), "add_to_draft")).toBeUndefined();
  });

  it("refuses the change, with a reference, when the person's object can't be reached", async () => {
    const unreachable = {
      getByName: () => ({
        takeWriteSlot: async () => {
          throw new Error("the object couldn't be reached");
        },
      }),
    } as unknown as DurableObjectNamespace<UserState>;
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const result = await refuseOverLimit(contextFor(uniqueOrgId("person")), "add_to_draft", unreachable);
      expect(result?.isError).toBe(true);
      const text = result?.content[0].text ?? "";
      expect(text).toMatch(
        /^Your change limit couldn't be checked just now, so nothing was changed\. Try again in a few seconds\. \(ref ([0-9a-f-]{36})\)$/,
      );
      const line = JSON.parse(String(logged.mock.calls[0]?.[0])) as Record<string, unknown>;
      expect(Object.keys(line).slice(0, 2)).toEqual(["org", "request"]);
      expect(line).toMatchObject({ org: "fixture-a", request: "test-request", event: "user_state_error", tool: "add_to_draft" });
      expect(text).toContain(`(ref ${line.ref})`);
    } finally {
      logged.mockRestore();
    }
  });
});
