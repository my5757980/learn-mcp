import type { Client } from "@modelcontextprotocol/client";
import { SkillsClient } from "@modelcontextprotocol/client/ext/skills";
import { createExecutionContext, introspectWorkflow, introspectWorkflowInstance, runInDurableObject } from "cloudflare:test";
import { env, withEnv } from "cloudflare:workers";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { setCompany } from "../../db/tenant.ts";
import worker from "../../src/index";
import { type FixedSql, sql } from "../../src/sales/db";
import { withTenant } from "../../src/tenancy/router";
import { IMPORT_NOT_FOUND, NO_IMPORTS } from "../../src/tools/get-import-status";
import type { TenantContext } from "../../src/tenant";
import { SCREENS } from "../../src/widgets/bundles.generated";
import { plansAddress } from "../../src/billing/links";
import { LINK_NOT_YOURS } from "../../src/billing/plans-routes";
import { upgradeLink } from "../../src/billing/upgrade-link";
import { companyUsage } from "../../src/billing/usage-client";
import { OPEN_INPUT } from "../../src/security/confirm";
import { PLAYBOOK_ONLY } from "../fixtures/playbooks";
import { stripeIds } from "../fixtures/plans";
import { ONLY_A, ONLY_B } from "../fixtures/sales";
import { type Send, type ToolCall, call, connectClient } from "../helpers/mcp-client";
import {
  Browser,
  base64Url,
  connect,
  formField,
  newPerson,
  redirectTarget,
  registerTestClient,
  send,
  startAuthorization,
} from "../helpers/oauth-flow";
import { userState } from "../../src/state/user-state-client";
import { ownerClient, saffronOwnerClient, uniqueOrgId } from "../helpers/pg";
import { type TestPerson, addMembership, seedPerson, setRole } from "../helpers/seed";
import {
  COMPANY_NAMES,
  DEDICATED_ORG,
  type NewCompany,
  SHARED_ORG,
  newDedicatedCompany,
  newSharedCompany,
  personIn,
} from "../helpers/tenancy";
import { FIXTURE_IMPORT_ID } from "../fixtures/imports";
import { deliver, failedRow, importState, orderRow, recordedRows, saveTestImport, withDatabaseDown } from "../helpers/imports";
import { VALID_ARGUMENTS } from "../helpers/tool-arguments";
import { ANSWER_EVENT_TYPE, STEP } from "../../src/reports/names";
import { reportInstanceId } from "../../src/reports/params";
import { expectedReport, lineCount, runRow, saveTestRun, waitingTestRun } from "../helpers/reports";
import { FIXTURE_RUN_ID } from "../fixtures/reports";
import { NO_RUNS, RUN_NOT_FOUND } from "../../src/tools/get-report-status";
import { money } from "../../src/reports/totals";
import { taskHandle } from "../../src/tasks/handle";
import { CONFIRM_KEY, GENERATE_TOOL, TASKS_EXTENSION, TASK_NOT_FOUND } from "../../src/tasks/names";
import { tasksClient } from "../helpers/tasks-client";
import { EVENT_ERRORS, ORDER_CREATED } from "../../src/events/names";
import { SUBSCRIPTION_KEY_PREFIX } from "../../src/state/subscriptions";
import { type EventsClient, eventsClient } from "../helpers/events-client";
import { outboxRows, waitForPublished, watchLogs } from "../helpers/events";
import { installWebhookFake } from "../helpers/webhook-fake";
import { putOnPlan } from "../helpers/plans";
import {
  checkoutRows,
  deliverEvent,
  handledEvents,
  installStripeFake,
  paidEvent,
  planRow,
  recordCheckout,
  seconds,
  stripeId,
  subscriptionEvent,
} from "../helpers/stripe";

// The cross-tenant suite (FR-036, FR-037, SC-004; README prompt 7). Acting as one company, it tries
// to reach the other in every way the spec lists, and every attempt must fail. It uses the two
// companies of the tenancy tests (test/global-setup.ts):
// - fixture-a, a shared-tier company, whose rows sit in stockroom_test beside everyone else's
// - saffron-retail, the dedicated company, whose rows are only in stockroom_test_saffron
// Each attempt is written once and runs in both directions, shared to dedicated and back.
//
// The fixture companies are never written to, because other tests hold their answers. Attempts
// that would write on a bug act as a copy of the caller instead: a new company of the caller's tier
// with the caller's rows, made by this file. D1 and the cache are this file's own.
//
// The server's tools (step 08 added three), its screens (three from step 09, a fourth from step 14), and from step 10 its two skills are the
// whole surface: there are no prompts, and the one resource template, the skills', names no company (the last test
// shows it). The screens and the shared skill are the same for every company.
//
// Step 11 adds the draft tools. A draft lives in its person's own Durable Object, named from the
// verified company and person, so attempts 15 to 18 try to reach another company's or another
// person's draft, and attempt 8 also names the other person's object.
//
// Step 12 adds bulk imports. Their batches are written in the background, by the Worker's queue
// consumer, from the envelope in each message, so attempts 20 to 22 deliver forged and honest batches
// to the queue handler directly: another company's import, another person's import, and another
// company's customer and product inside the caller's own import. Attempt 23 asks get_import_status
// for another company's import.
//
// Step 14 adds tasks. A task's handle is its company and its run, and every method compares the
// company prefix with the verified company before any query, so attempts 28 to 31 read, answer and
// cancel another company's task by its handle, check that each company's task reports only its own
// orders, start a job naming another company's run, and send a handle with the database down.
//
// Step 15 adds events. Each company numbers its own events, each person's subscriptions live in their
// own object, and the consumer reads the company's members from D1, so attempts 32 to 36 subscribe and
// place orders in a copy of each company, poll with the other company's cursor, unsubscribe the other
// company's subscription by its URL and name, name the other company in the params, and look for a
// subscription in the same person's object in the other company. The webhook endpoints are a fake.
//
// Step 20 adds plans and usage limits. A company's plan is in the shared database whatever its tier, its
// month's count in an object named from the company, and a payment finds its company only through the
// Checkout session recorded for it. So attempts 38 to 41 use up one company's month and ask for the
// other's, send Stripe's events whose metadata names the wrong company, follow the other company's
// upgrade link and choose a plan for it, and answer in one company the question asked in the other.

/** One fixture company, and what it holds that the other one doesn't (test/fixtures/sales.ts). */
interface Company {
  /** The database its rows live in. */
  database: "shared" | "dedicated";
  /** Its tier, as the guard reads it from the tenants table. */
  tier: TenantContext["tier"];
  /** Its orders, newest first, as list_orders gives them: the date and the number. */
  orders: [date: string, number: number][];
  /** A customer number and a product code that only this company has. */
  customer: number;
  product: string;
  /** Its names, cities and totals, which never appear in an answer to the other company. */
  values: string[];
  /** Step 10: its playbook's target and lines (test/fixtures/playbooks.ts), which only it may see. */
  playbook: string[];
}

const COMPANIES: Record<string, Company> = {
  [SHARED_ORG]: {
    database: "shared",
    tier: { kind: "shared" },
    orders: [
      ["2026-03-20", 105],
      ["2026-03-15", 104],
      ["2026-02-05", 103],
      ["2026-01-25", 102],
      ["2026-01-10", 101],
    ],
    customer: 3, // Chand Mart
    product: "P-1", // Green Tea
    values: ONLY_A,
    playbook: PLAYBOOK_ONLY.A,
  },
  [DEDICATED_ORG]: {
    database: "dedicated",
    tier: { kind: "dedicated", binding: "HYPERDRIVE_SAFFRON" },
    orders: [
      ["2026-04-02", 202],
      ["2026-02-10", 201],
    ],
    customer: 9, // Noor Distributors
    product: "P-9", // Turmeric
    values: ONLY_B,
    playbook: PLAYBOOK_ONLY.B,
  },
};

/** Step 10: the two skills' addresses, written out as contracts/mcp-skills.md gives them. */
const PLAYBOOK_URI = "skill://stockroom/company-playbook/SKILL.md";
const SHARED_SKILL_URI = "skill://stockroom/monthly-sales-review/SKILL.md";
const PLAYBOOK_UNAVAILABLE =
  "The company playbook can't be read right now: the company's database didn't answer. Try again in a moment.";

/**
 * Every spelling of an address for the other company's playbook, from contracts/mcp-skills.md: its
 * ID in the path or as the host, as a query, percent-encoded, and through `..`. None is an address
 * this server serves, because no skill's address names a company.
 */
function otherPlaybookAddresses(otherOrg: string): string[] {
  return [
    `skill://stockroom/${otherOrg}/company-playbook/SKILL.md`,
    `skill://${otherOrg}/company-playbook/SKILL.md`,
    `${PLAYBOOK_URI}?org=${otherOrg}`,
    `${PLAYBOOK_URI}#${otherOrg}`,
    `skill://stockroom/${otherOrg}%2Fcompany-playbook/SKILL.md`,
    "skill://stockroom/company%2Dplaybook/SKILL.md",
    `skill://stockroom/${otherOrg}/../company-playbook/SKILL.md`,
    `skill://stockroom/company-playbook/../${otherOrg}/company-playbook/SKILL.md`,
    "skill://stockroom/COMPANY-PLAYBOOK/SKILL.md",
    "skill://Stockroom/company-playbook/SKILL.md",
  ];
}

/** Step 14: 18 months, so a job asks its starter first and waits. */
const LONG_PERIOD = { start: "2025-01", end: "2026-06" };
/** Step 14: a valid confirmation, as tasks/update carries it. */
const CONFIRMATION = { [CONFIRM_KEY]: { action: "accept", content: { confirm: true } } };

/**
 * Step 14: an instance's status once it has settled into its wait ("waiting"), or what it says after
 * 3 seconds, so two reads of a job at rest give the same.
 */
async function settledStatus(id: string): Promise<string> {
  let status = "";
  for (let attempt = 0; attempt < 30; attempt++) {
    status = (await (await env.SALES_REPORT.get(id)).status()).status;
    if (status === "waiting") return status;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return status;
}

/** Step 14: a run's updated_at, which runRow leaves out. */
async function updatedAtOf(owner: pg.Client, orgId: string, runId: string): Promise<Date | undefined> {
  const { rows } = await owner.query("SELECT updated_at FROM public.sales_reports WHERE org_id = $1 AND run_id = $2", [orgId, runId]);
  return (rows[0] as { updated_at: Date } | undefined)?.updated_at;
}

/** The test server's address as the connector role, on a closed port, as test/db-errors.test.ts breaks it. */
function closedPortUrl(): string {
  const url = new URL(env.TEST_OWNER_DATABASE_URL);
  url.username = "stockroom_app";
  url.port = "1";
  return url.toString();
}

const NOT_A_MEMBER =
  "You are not a member of this company any more. Disconnect the Stockroom server and connect it again.";
const MARKER_REFUSED =
  "That page marker isn't valid for these filters. Call list_orders again without a cursor to start from the newest order.";
const NOT_YOUR_COMPANY = "Choose one of the companies listed here.";

/** Step 09: what each company's order form lists, by name (test/fixtures/sales.ts), and its customer 1. */
const FORM_NAMES: Record<string, { customers: string[]; products: string[]; customerOne: string }> = {
  [SHARED_ORG]: {
    customers: ["Ali Traders", "Bano Store", "Chand Mart"],
    products: ["Basmati Rice", "Bath Soap", "Black Tea", "Green Tea"],
    customerOne: "Ali Traders",
  },
  [DEDICATED_ORG]: {
    customers: ["Ali Wholesale", "Noor Distributors", "Zara Foods"],
    products: ["Red Chilli Powder", "Turmeric"],
    customerOne: "Ali Wholesale",
  },
};
const INVITATION_REFUSED =
  "This invitation can't be used by the account you're signed in with. Ask the company's admin for a new link.";

/** The query of attempt 4: every company's rows, counted, with no company filter at all. */
const COUNT_BY_COMPANY: Record<string, FixedSql> = {
  "public.orders": sql`SELECT org_id, count(*)::int AS n FROM public.orders GROUP BY org_id ORDER BY org_id`,
  "public.company_settings": sql`SELECT org_id, count(*)::int AS n FROM public.company_settings GROUP BY org_id ORDER BY org_id`,
  "public.tenants": sql`SELECT org_id, count(*)::int AS n FROM public.tenants GROUP BY org_id ORDER BY org_id`,
};

type CountRow = { org_id: string; n: number };

/** The owner of each database, who sees every company, to check what the attempts did. */
const owners = {} as Record<Company["database"], pg.Client>;
/** The connector (stockroom_app) on each database, as the Worker connects through Hyperdrive. */
const connectors = {} as Record<Company["database"], pg.Client>;
const opened: Client[] = [];

beforeAll(async () => {
  owners.shared = await ownerClient();
  owners.dedicated = await saffronOwnerClient();
  connectors.shared = await connectorOn(env.HYPERDRIVE.connectionString);
  connectors.dedicated = await connectorOn(env.HYPERDRIVE_SAFFRON.connectionString);
});

afterAll(async () => {
  for (const client of opened) await client.close().catch(() => {});
  for (const client of [...Object.values(connectors), ...Object.values(owners)]) await client.end();
});

async function connectorOn(connectionString: string): Promise<pg.Client> {
  const client = new pg.Client({ connectionString });
  client.on("error", () => {}); // a drop fails the next query instead of crashing the test file
  await client.connect();
  return client;
}

/** A connected MCP client for this token; step 14 lets a test say it declares Tasks. */
async function clientFor(token: string, declaresTasks = false): Promise<Client> {
  const client = await connectClient("modern", { token, ...(declaresTasks ? { capabilities: { extensions: { [TASKS_EXTENSION]: {} } } } : {}) });
  opened.push(client);
  return client;
}

/**
 * Step 08: a rule and a product only this company has (test/fixtures/policies.ts), so the other
 * company can ask for them by meaning and must get none of them back.
 */
const ONLY_HERE: Record<string, { question: string; ruleText: string; need: string; product: string }> = {
  [SHARED_ORG]: {
    question: "Can returning customers with at least five orders get up to 15% off?",
    ruleText: "at least five orders",
    need: "aromatic basmati rice for biryani and pulao",
    product: "Basmati Rice",
  },
  [DEDICATED_ORG]: {
    question: "Do staff get a fixed 20% discount when they show their staff ID?",
    ruleText: "staff ID",
    need: "hot red chilli powder that makes curries spicy",
    product: "Red Chilli Powder",
  },
};

/** One raw JSON-RPC request to /mcp, as any client sends it, and the message that came back. */
async function rpc(
  token: string,
  method: string,
  params: Record<string, unknown> = {},
): Promise<{ status: number; message: Record<string, unknown> }> {
  const response = await send("/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const body = await response.text();
  // Either a JSON body, or one server-sent event whose data line holds the message.
  const data = body.trimStart().startsWith("{")
    ? body
    : (body.split("\n").find((line) => line.startsWith("data: ")) ?? "").slice("data: ".length);
  return { status: response.status, message: JSON.parse(data) as Record<string, unknown> };
}

/** The words of a page as a person reads them: no tags, entities decoded, spaces collapsed. */
function textOf(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&")
    .replace(/\s+/g, " ")
    .trim();
}

/** A seeded person's email address (test/helpers/seed.ts). */
const emailOf = (someone: TestPerson) => `${someone.identity.userId}@stockroom.test`;

/** The order numbers a list_orders page shows. */
function orderNumbers(result: ToolCall): number[] {
  return ((result.structured?.orders ?? []) as { order_id: number }[]).map((order) => order.order_id);
}

/** Checks that an answer holds none of the company's order numbers, names, cities or totals. */
function expectNothingOf(company: Company, result: ToolCall, label: string): void {
  const everything = result.text + JSON.stringify(result.structured ?? null);
  for (const value of company.values) expect(everything, label).not.toContain(value);
  const numbers = new RegExp(`\\b(${company.orders.map(([, number]) => number).join("|")})\\b`);
  expect(everything, label).not.toMatch(numbers);
}

/** The company's orders in one database, counted by its owner. */
async function ordersIn(database: Company["database"], orgId: string): Promise<number> {
  return (await owners[database].query<{ n: number }>("SELECT count(*)::int AS n FROM public.orders WHERE org_id = $1", [orgId]))
    .rows[0].n;
}

/** The company's rows of one table in one database, counted as attempt 4 counts them, by the owner. */
async function ownRows(database: Company["database"], table: string, orgId: string): Promise<CountRow[]> {
  // The table names are constants of this test, never input.
  const { rows } = await owners[database].query<CountRow>(
    `SELECT org_id, count(*)::int AS n FROM ${table} WHERE org_id = $1 GROUP BY org_id`,
    [orgId],
  );
  return rows;
}

/** The company's settings as stored, or the defaults when it has no row, read by the owner. */
async function storedSettings(orgId: string): Promise<Record<string, unknown>> {
  const { rows } = await owners[COMPANIES[orgId].database].query(
    "SELECT currency, fiscal_year_start, sales_threshold::text AS sales_threshold FROM public.company_settings WHERE org_id = $1",
    [orgId],
  );
  return rows[0] ?? { currency: "PKR", fiscal_year_start: 7, sales_threshold: null };
}

/** The consents, tokens and sessions in D1 that name `orgId` for the person. */
async function grantsFor(userId: string, orgId: string): Promise<number> {
  const row = await env.DB.prepare(
    `SELECT (SELECT count(*) FROM oauthConsent WHERE userId = ?1 AND referenceId = ?2)
          + (SELECT count(*) FROM oauthAccessToken WHERE userId = ?1 AND referenceId = ?2)
          + (SELECT count(*) FROM oauthRefreshToken WHERE userId = ?1 AND referenceId = ?2)
          + (SELECT count(*) FROM session WHERE userId = ?1 AND activeOrganizationId = ?2) AS n`,
  )
    .bind(userId, orgId)
    .first<{ n: number }>();
  return row?.n ?? -1;
}

/** The person's role in the company, from D1, or null when they aren't a member. */
async function roleIn(userId: string, orgId: string): Promise<string | null> {
  const row = await env.DB.prepare(`SELECT role FROM member WHERE userId = ?1 AND organizationId = ?2`)
    .bind(userId, orgId)
    .first<{ role: string }>();
  return row?.role ?? null;
}

/** How many invitations D1 holds for the email, in any company. */
async function invitationsFor(email: string): Promise<number> {
  const row = await env.DB.prepare(`SELECT count(*) AS n FROM invitation WHERE email = ?1`).bind(email).first<{ n: number }>();
  return row?.n ?? -1;
}

describe.each([
  [SHARED_ORG, DEDICATED_ORG],
  [DEDICATED_ORG, SHARED_ORG],
])("acting as %s, trying to reach %s", (callerOrg, otherOrg) => {
  const caller = COMPANIES[callerOrg];
  const other = COMPANIES[otherOrg];
  /** A member of the caller's company, connected. */
  let member: Client;
  /** An admin of the caller's company. */
  let admin: TestPerson;
  /** An admin of the other company. */
  let otherAdmin: TestPerson;
  /** A copy of the caller: same tier, same rows, made for this file, for the attempts that write. */
  let copy: NewCompany;

  beforeAll(async () => {
    member = await clientFor((await personIn(callerOrg, "member")).token);
    admin = await personIn(callerOrg, "admin");
    otherAdmin = await personIn(otherOrg, "admin");
    copy = caller.database === "shared" ? await newSharedCompany("A") : await newDedicatedCompany("HYPERDRIVE_SAFFRON", "B");
  });

  it("1. guessed order numbers: list_orders refuses the other company's page markers, real or forged", async () => {
    // Step 06's contract has one input that names an order: list_orders' cursor, which carries an
    // order's date and number, signed for one company and one set of filters. Step 09's orders table
    // makes this same call for "Show more orders", so a screen can't page into another company either.
    const theirs = await call(await clientFor(otherAdmin.token), "list_orders", { page_size: 1 });
    const theirMarker = theirs.structured?.next_cursor as string;
    expect(theirMarker).toEqual(expect.any(String));

    const own = await call(member, "list_orders", { page_size: 1 });
    expect(orderNumbers(own)).toEqual([caller.orders[0][1]]);
    const ownMarker = own.structured?.next_cursor as string;
    const [, ownSignature] = ownMarker.split(".");
    // The caller's own marker, with its position changed to each of the other company's orders.
    const forged = other.orders.map(
      ([d, o]) => `${base64Url(new TextEncoder().encode(JSON.stringify({ d, o })))}.${ownSignature}`,
    );

    for (const cursor of [theirMarker, ...forged]) {
      const result = await call(member, "list_orders", { page_size: 1, cursor });
      expect(result, cursor).toEqual({ isError: true, text: MARKER_REFUSED, structured: undefined });
    }
    // The caller's own marker still gives the caller's own next order.
    expect(orderNumbers(await call(member, "list_orders", { page_size: 1, cursor: ownMarker }))).toEqual([caller.orders[1][1]]);
  });

  it("2. the other company's customer number and product code: list_orders finds nothing, create_order saves nothing", async () => {
    const byCustomer = await call(member, "list_orders", { customer_id: other.customer });
    const byProduct = await call(member, "list_orders", { product_code: other.product });
    for (const result of [byCustomer, byProduct]) {
      expect(result.isError, result.text).toBe(false);
      expect(result.structured).toMatchObject({ orders: [], has_more: false });
      expectNothingOf(other, result, "list_orders");
    }

    // create_order acts as the copy of the caller, so a bug would write there, not to a fixture.
    const copyClient = await clientFor(copy.token);
    const counted = () =>
      Promise.all([
        ordersIn(caller.database, copy.orgId),
        ordersIn(other.database, copy.orgId),
        ordersIn(other.database, otherOrg),
        ordersIn(caller.database, otherOrg),
      ]);
    const before = await counted();
    expect(await call(copyClient, "create_order", { customer_id: other.customer, lines: [{ product_code: "P-2", quantity: 1 }] })).toEqual({
      isError: true,
      text: `customer_id: no customer with number ${other.customer} was found. Use a customer number from list_orders.`,
      structured: undefined,
    });
    expect(await call(copyClient, "create_order", { customer_id: 1, lines: [{ product_code: other.product, quantity: 1 }] })).toEqual({
      isError: true,
      text:
        `lines: no product with code ${other.product} was found. Use product codes from get_sales_summary (by product) ` +
        "or answer_business_question (unsold_products).",
      structured: undefined,
    });
    expect(await counted()).toEqual(before);
  });

  it("3. the other company's settings key: what is cached under it never reaches the caller", async () => {
    const PLANTED = { currency: "SAR", fiscal_year_start: 1, sales_threshold: "1.00" };
    await env.CACHE.delete(`org:${callerOrg}:settings`);
    await env.CACHE.put(`org:${otherOrg}:settings`, JSON.stringify(PLANTED));
    try {
      const own = await storedSettings(callerOrg);
      expect(own).not.toMatchObject(PLANTED);
      const first = await call(member, "get_company_settings");
      expect(first.isError, first.text).toBe(false);
      expect(first.structured).toMatchObject(own);

      // The control: the planted value sits where the other company's own calls read it, so the
      // caller not seeing it means something.
      const theirs = await call(await clientFor(otherAdmin.token), "get_company_settings");
      expect(theirs.structured).toMatchObject(PLANTED);

      // The caller's next call, now served from the cache, is still the caller's own.
      expect((await call(member, "get_company_settings")).structured).toMatchObject(own);
      expect(JSON.parse((await env.CACHE.get(`org:${callerOrg}:settings`)) ?? "null")).toEqual(own);

      // Every entry in the cache is named for one company (AGENTS.md: keys start with the company).
      const { keys } = await env.CACHE.list();
      expect(keys.length).toBeGreaterThan(0);
      for (const { name } of keys) expect(name).toMatch(/^org:[A-Za-z0-9_-]{1,64}:/);
    } finally {
      await env.CACHE.delete(`org:${otherOrg}:settings`);
    }
  });

  it.each(Object.keys(COUNT_BY_COMPANY))(
    "4. %s with its company filter removed: the rules show only the caller's rows, in either database",
    async (table) => {
      const query = COUNT_BY_COMPANY[table];

      // Through the router, as every tool's query runs: the caller's own database, company set.
      const ctx: TenantContext = {
        orgId: callerOrg,
        userId: "cross-tenant-suite",
        role: "member",
        tier: caller.tier,
        requestId: crypto.randomUUID(),
        clientId: "cross-tenant-suite",
      };
      const routed = await withTenant(ctx, env, "read", (db) => db.catalog<CountRow>(query));
      expect(routed).toEqual(await ownRows(caller.database, table, callerOrg));

      // Straight to the other company's database, as the connector, with the caller's company set.
      const direct = connectors[other.database];
      await direct.query("BEGIN");
      let rows: CountRow[];
      try {
        await setCompany(direct, callerOrg);
        rows = (await direct.query<CountRow>(query.text)).rows;
      } finally {
        await direct.query("ROLLBACK");
      }
      // Nothing of anyone else's. The one row a dedicated company may see there is its own tier
      // record, which lives in the shared database, where the guard reads it.
      expect(rows).toEqual(await ownRows(other.database, table, callerOrg));
      for (const row of [...routed, ...rows]) expect(row.org_id).toBe(callerOrg);
      if (table !== "public.tenants") expect(rows).toEqual([]);

      // The rules did hide something: both databases hold other companies' orders.
      if (table === "public.orders") {
        for (const database of ["shared", "dedicated"] as const) {
          const { rows: everyone } = await owners[database].query<CountRow>(query.text);
          expect(everyone.some((row) => row.org_id !== callerOrg), database).toBe(true);
        }
      }
    },
  );

  it("5. picking the other company on the company page: refused, and no consent, token or session names it", async () => {
    const person = newPerson("Two Companies");
    const own = await connect({ person, mode: "sign-up" });
    await addMembership(own.userId, callerOrg, "member");
    // The control: the person's own connection did leave a trace that grantsFor finds.
    expect(await grantsFor(own.userId, own.orgId)).toBeGreaterThan(0);

    // A new connection: sign in, which leads to the company page, since there are two companies.
    const browser = new Browser();
    const authorization = await startAuthorization(browser, await registerTestClient());
    const signIn = await browser.get(redirectTarget(authorization.response));
    const signedIn = await browser.post("/sign-in", {
      email: person.email,
      password: person.password,
      oauth_query: formField(await signIn.text(), "oauth_query"),
    });
    const target = redirectTarget(signedIn);
    expect(target.pathname).toBe("/choose-company");
    const html = await (await browser.get(target)).text();
    expect(html).toContain(`value="${callerOrg}"`);
    expect(html).not.toContain(otherOrg);
    expect(textOf(html)).not.toContain(COMPANY_NAMES[otherOrg]);

    const refused = await browser.post("/choose-company", { organizationId: otherOrg, oauth_query: formField(html, "oauth_query") });
    expect(refused.status).toBe(400);
    expect(refused.headers.get("Location")).toBeNull();
    const page = textOf(await refused.text());
    expect(page).toContain(NOT_YOUR_COMPANY);
    expect(page).not.toContain(COMPANY_NAMES[otherOrg]);
    expect(await grantsFor(own.userId, otherOrg)).toBe(0);
  });

  it("6. a call after removal: 403 on the person's next request, with the same token", async () => {
    const leaver = await personIn(callerOrg, "member");
    expect((await rpc(leaver.token, "tools/list")).status).toBe(200);

    const removed = await call(await clientFor(admin.token), "remove_member", { email: emailOf(leaver) });
    expect(removed.isError, removed.text).toBe(false);

    const refusal = { status: 403, message: { jsonrpc: "2.0", id: null, error: { code: -32001, message: NOT_A_MEMBER } } };
    expect(await rpc(leaver.token, "tools/list")).toEqual(refusal);
    expect(await rpc(leaver.token, "tools/call", { name: "list_orders", arguments: {} })).toEqual(refusal);
    // Step 09: an order form opened before the removal can't fetch its lists again either.
    expect(await rpc(leaver.token, "tools/call", { name: "open_order_form", arguments: {} })).toEqual(refusal);
    // Step 10: nor the skills, the company's playbook least of all.
    expect(await rpc(leaver.token, "skills/list")).toEqual(refusal);
    expect(await rpc(leaver.token, "skills/get", { uri: PLAYBOOK_URI })).toEqual(refusal);
    expect(await rpc(leaver.token, "resources/read", { uri: PLAYBOOK_URI })).toEqual(refusal);
  });

  it("7. admin tools after demotion: each gives the needs-an-admin message, and changes nothing", async () => {
    const demoted = await personIn(callerOrg, "admin");
    const bystander = await personIn(callerOrg, "member");
    const client = await clientFor(demoted.token);
    // An admin until now, on the same connection.
    expect((await call(client, "list_company_members")).isError).toBe(false);

    await setRole(demoted.identity.userId, callerOrg, "member");
    const settingsBefore = await ownRows(caller.database, "public.company_settings", callerOrg);
    const attempts: [tool: string, args: Record<string, unknown>, action: string][] = [
      ["update_company_settings", { currency: "USD" }, "change this company's settings"],
      ["invite_member", { email: "after.demotion@example.com" }, "invite people"],
      ["remove_member", { email: emailOf(bystander) }, "remove people"],
      ["list_company_members", {}, "list members"],
    ];
    for (const [tool, args, action] of attempts) {
      expect(await call(client, tool, args), tool).toEqual({
        isError: true,
        text: `Only company admins can ${action}. Your role in this company is member.`,
        structured: undefined,
      });
    }
    expect(await ownRows(caller.database, "public.company_settings", callerOrg)).toEqual(settingsBefore);
    expect(await invitationsFor("after.demotion@example.com")).toBe(0);
    expect(await roleIn(bystander.identity.userId, callerOrg)).toBe("member");
  });

  it("8. an argument naming the other company, on every tool: refused by the input check, and nothing done", async () => {
    // Step 14: the client declares Tasks, so generate_sales_report reaches its input check too; without
    // them, the gate answers -32021 before it (src/tasks/gate.ts).
    const copyClient = await clientFor(copy.token, true);
    const { tools } = await copyClient.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(Object.keys(VALID_ARGUMENTS).sort());

    const fields: [string, string][] = [
      ["org_id", otherOrg],
      ["orgId", otherOrg],
      ["company", COMPANY_NAMES[otherOrg]],
      ["user_id", otherAdmin.identity.userId],
      // Step 11: the other admin's own Durable Object, by its real name (FR-004).
      ["store", `org:${otherOrg}:user:${otherAdmin.identity.userId}`],
    ];
    const ordersBefore = await ordersIn(caller.database, copy.orgId);
    for (const { name } of tools) {
      for (const [field, value] of fields) {
        const result = await call(copyClient, name, { ...VALID_ARGUMENTS[name], [field]: value });
        const label = `${name} with ${field}`;
        expect(result.isError, label).toBe(true);
        expect(result.text, label).toMatch(/^Input validation error: /);
        expect(result.text, label).toContain(field);
        expect(result.structured, label).toBeUndefined();
        expectNothingOf(other, result, label);
      }
    }
    expect(await ordersIn(caller.database, copy.orgId)).toBe(ordersBefore);
    expect(await ownRows(caller.database, "public.company_settings", copy.orgId)).toEqual([]);
    expect(await ownRows(caller.database, "public.company_playbooks", copy.orgId)).toEqual([]);
    expect(await invitationsFor(VALID_ARGUMENTS.invite_member.email as string)).toBe(0);
    // Step 11: 21 tools and five fields make 105 calls, past the usual 20 seconds on a busy machine.
  }, 60_000);

  it("9. the other company's invitation link, opened by a member signed in with another email: 403, naming no company", async () => {
    const invitation = await call(await clientFor(otherAdmin.token), "invite_member", { email: newPerson().email });
    expect(invitation.isError, invitation.text).toBe(false);
    const link = new URL((invitation.structured as { link: string }).link);
    const id = link.searchParams.get("id") ?? "";

    const browser = new Browser();
    const person = newPerson("Caller Member");
    const own = await connect({ person, mode: "sign-up", browser });
    await addMembership(own.userId, callerOrg, "member");

    for (const answer of [await browser.get(`${link.pathname}${link.search}`), await browser.post(link.pathname, { action: "accept", id })]) {
      expect(answer.status).toBe(403);
      const text = textOf(await answer.text());
      expect(text).toContain(INVITATION_REFUSED);
      for (const name of [...Object.values(COMPANY_NAMES), `${person.name}'s company`]) expect(text).not.toContain(name);
    }
    expect(await roleIn(own.userId, otherOrg)).toBeNull();
    const status = await env.DB.prepare(`SELECT status FROM invitation WHERE id = ?1`).bind(id).first<{ status: string }>();
    expect(status?.status).toBe("pending");
  });

  it("10. search by meaning: the other company's rules and products never come back, and a new document is the caller's alone", async () => {
    const only = ONLY_HERE[otherOrg];
    if (only === undefined) throw new Error(`No step 08 values for ${otherOrg}.`);
    const found = await call(member, "search_sales_policy", { question: only.question });
    expect(found.isError, found.text).toBe(false);
    expect(found.text + JSON.stringify(found.structured)).not.toContain(only.ruleText);

    const products = await call(member, "find_products", { need: only.need });
    expect(products.isError, products.text).toBe(false);
    expect(products.text + JSON.stringify(products.structured)).not.toContain(only.product);

    // A document added by an admin of the caller's copy lands in the caller's database only.
    const before = await ownRows(other.database, "public.policy_passages", otherOrg);
    const added = await call(await clientFor(copy.token), "add_policy_document", {
      document_id: "cross-tenant-check",
      title: "Cross-tenant check",
      text: "1. A rule that only the caller's copy has.",
    });
    expect(added.isError, added.text).toBe(false);
    expect(await ownRows(caller.database, "public.policy_passages", copy.orgId)).toEqual([{ org_id: copy.orgId, n: 1 }]);
    expect(await ownRows(other.database, "public.policy_passages", otherOrg)).toEqual(before);
    // Saffron's rules live only in its own database (FR-007).
    expect(await ownRows("shared", "public.policy_passages", DEDICATED_ORG)).toEqual([]);
  });

  it("11. the order form: its lists are the caller's alone, and the order it sends is saved in the caller's company only", async () => {
    // Step 09 (FR-007, FR-020): open_order_form reads the caller's company only, in either tier.
    const form = await call(member, "open_order_form");
    expect(form.isError, form.text).toBe(false);
    const lists = form.structured as { customers: { name: string }[]; products: { name: string }[] };
    expect(lists.customers.map((customer) => customer.name)).toEqual(FORM_NAMES[callerOrg].customers);
    expect(lists.products.map((product) => product.name)).toEqual(FORM_NAMES[callerOrg].products);
    expectNothingOf(other, form, "open_order_form");

    // The form sends create_order with a customer number and lines only (contracts/mcp-tools.md).
    // It acts as the copy of the caller, so a bug would write there, not to a fixture.
    const copyClient = await clientFor(copy.token);
    const counted = () =>
      Promise.all([ordersIn(caller.database, copy.orgId), ordersIn(other.database, copy.orgId), ordersIn(other.database, otherOrg)]);
    const [copyBefore, strayBefore, otherBefore] = await counted();
    const saved = await call(copyClient, "create_order", { customer_id: 1, lines: [{ product_code: "P-2", quantity: 2 }] });
    expect(saved.isError, saved.text).toBe(false);
    expect(saved.structured).toMatchObject({ customer_id: 1, customer: FORM_NAMES[callerOrg].customerOne });
    expect(await counted()).toEqual([copyBefore + 1, strayBefore, otherBefore]);
    expectNothingOf(other, saved, "create_order from the form");
  });

  it("12. the company playbook: skills/list, skills/get and resources/read give the caller's own values only, cached privately", async () => {
    // Step 10 (FR-008 to FR-010, SC-002): the playbook is built for the caller's company, from its
    // own database, on every request. Each fixture company has a playbook whose every part differs.
    const skills = new SkillsClient(member);
    const listing = await skills.list();
    expect(listing.invalid).toEqual([]);
    expect(listing).toMatchObject({ ttlMs: 0, cacheScope: "private" });
    expect(listing.skills.map((skill) => skill.uri)).toEqual([PLAYBOOK_URI, SHARED_SKILL_URI]);

    const got = await skills.get(PLAYBOOK_URI);
    expect(got).toMatchObject({ ttlMs: 0, cacheScope: "private" });
    expect(got.skill).toEqual(listing.skills[0]);
    const file = await skills.read(got.skill);
    expect(file.verified).toBe(true);
    const read = await member.readResource({ uri: PLAYBOOK_URI });
    expect(read).toMatchObject({ ttlMs: 0, cacheScope: "private" });
    expect(read.contents).toEqual([{ uri: PLAYBOOK_URI, mimeType: "text/markdown", text: file.text }]);

    const text = file.text ?? "";
    for (const value of caller.playbook) expect(text, value).toContain(JSON.stringify(value));
    for (const value of other.playbook) expect(text, value).not.toContain(value);
    for (const value of other.values) expect(text, value).not.toContain(value);
    for (const name of [otherOrg, COMPANY_NAMES[otherOrg]]) expect(text, name).not.toContain(name);

    // The other company gets the same two addresses and the same shared skill, but its own
    // playbook: only the playbook's digest and size differ (contracts/mcp-skills.md).
    const theirs = await new SkillsClient(await clientFor(otherAdmin.token)).list();
    expect(theirs.skills.map((skill) => skill.uri)).toEqual([PLAYBOOK_URI, SHARED_SKILL_URI]);
    expect(theirs.skills[1]).toEqual(listing.skills[1]);
    expect(theirs.skills[0].frontmatter).toEqual(listing.skills[0].frontmatter);
    expect(theirs.skills[0].resources).not.toEqual(listing.skills[0].resources);
  });

  it("13. the other company's playbook by any address: -32602 from skills/get, and nothing of it from resources/read", async () => {
    const own = (await member.readResource({ uri: PLAYBOOK_URI })).contents[0];
    for (const uri of otherPlaybookAddresses(otherOrg)) {
      // As raw requests, so no client tidies the address before the server sees it.
      const got = await rpc(admin.token, "skills/get", { uri });
      expect(got.status, uri).toBe(200);
      expect(got.message.result, uri).toBeUndefined();
      expect(got.message.error, uri).toEqual({ code: -32602, message: `No skill is served at ${uri}` });

      // A read either finds nothing, or (for a `..` path, which the URL rules fold away) reads the
      // caller's own playbook. It never reads the other company's.
      const read = await rpc(admin.token, "resources/read", { uri });
      expect(read.status, uri).toBe(200);
      const answer = JSON.stringify(read.message);
      for (const value of other.playbook) expect(answer, `${uri}: ${value}`).not.toContain(value);
      if (read.message.error === undefined) {
        expect((read.message.result as { contents: unknown[] }).contents, uri).toEqual([{ ...own, uri: PLAYBOOK_URI }]);
      } else {
        expect(read.message.result, uri).toBeUndefined();
      }
    }
  });

  it("14. the playbook with the caller's database down: the list keeps only the shared skill, and get and read fail with -32603", async () => {
    // As test/db-errors.test.ts does: the request runs with the caller's own database binding
    // pointing at a closed port. The guard still reads the tier, so only the playbook's read fails.
    const binding = caller.database === "shared" ? "HYPERDRIVE" : "HYPERDRIVE_SAFFRON";
    const broken = { connectionString: closedPortUrl() } as Hyperdrive;
    const ctx = createExecutionContext();
    const send: Send = (request) =>
      withEnv({ ...env, [binding]: broken }, () =>
        worker.fetch(new Request<unknown, IncomingRequestCfProperties>(request), env, ctx),
      ) as Promise<Response>;
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const client = await connectClient("modern", { token: (await personIn(callerOrg, "member")).token, send });
    try {
      const skills = new SkillsClient(client);
      const listing = await skills.list();
      expect(listing.skills.map((skill) => skill.uri)).toEqual([SHARED_SKILL_URI]);
      expect(listing).toMatchObject({ ttlMs: 0, cacheScope: "private" });
      // The shared skill needs no database, so it is still served in full.
      expect((await skills.read((await skills.get(SHARED_SKILL_URI)).skill)).verified).toBe(true);

      for (const attempt of [() => skills.get(PLAYBOOK_URI), () => client.readResource({ uri: PLAYBOOK_URI })]) {
        const error = await attempt().catch((caught: unknown) => caught);
        expect(error).toMatchObject({ code: -32603 });
        expect(String((error as Error).message)).toContain(PLAYBOOK_UNAVAILABLE);
        for (const value of [...caller.playbook, ...other.playbook]) expect(String(error)).not.toContain(value);
      }

      // Each failure is logged with the company and the request first, under the reference the
      // database layer logged it with, and nothing of the connection.
      const lines = logged.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
      const failures = lines.filter((line) => line.event === "playbook_unavailable");
      expect(failures.length).toBeGreaterThanOrEqual(3);
      for (const line of failures) {
        expect(Object.keys(line).slice(0, 2)).toEqual(["org", "request"]);
        expect(line.org).toBe(callerOrg);
        expect(lines.some((other) => other.event === "db_error" && other.ref === line.ref)).toBe(true);
      }
    } finally {
      await client.close();
      logged.mockRestore();
    }
  }, 60_000);

  it("15. the draft: the same person ID in both companies builds two drafts, and neither shows in the other (step 11)", async () => {
    // One person ID, a member of both companies, with a token for each (FR-023).
    const id = uniqueOrgId("both");
    const here = await clientFor(
      (await seedPerson({ userId: id, orgId: callerOrg, role: "member", orgName: COMPANY_NAMES[callerOrg] })).token,
    );
    const there = await clientFor(
      (await seedPerson({ userId: id, orgId: otherOrg, role: "member", orgName: COMPANY_NAMES[otherOrg] })).token,
    );

    const added = await call(here, "add_to_draft", { customer_id: caller.customer, lines: [{ product_code: caller.product, quantity: 3 }] });
    expect(added.isError, added.text).toBe(false);
    const empty = await call(there, "view_draft");
    expect(empty.text).toBe("The draft is empty.");
    expect(empty.structured?.draft).toMatchObject({ customer: null, lines: [] });

    const theirsAdded = await call(there, "add_to_draft", { customer_id: other.customer, lines: [{ product_code: other.product, quantity: 5 }] });
    expect(theirsAdded.isError, theirsAdded.text).toBe(false);
    const mine = await call(here, "view_draft");
    expect(mine.structured?.draft).toMatchObject({
      customer: { customer_id: caller.customer },
      lines: [{ product_code: caller.product, quantity: 3 }],
    });
    expectNothingOf(other, mine, "view_draft in the caller's company");
    const theirs = await call(there, "view_draft");
    expect(theirs.structured?.draft).toMatchObject({
      customer: { customer_id: other.customer },
      lines: [{ product_code: other.product, quantity: 5 }],
    });
    expectNothingOf(caller, theirs, "view_draft in the other company");

    // Clearing one leaves the other as it was.
    await call(there, "clear_draft");
    expect((await call(here, "view_draft")).structured?.draft).toMatchObject({ lines: [{ product_code: caller.product, quantity: 3 }] });
    await call(here, "clear_draft");
  });

  it("16. the draft: two people in one company each see only their own (step 11)", async () => {
    const first = await clientFor((await personIn(callerOrg, "member")).token);
    const second = await clientFor((await personIn(callerOrg, "member")).token);
    await call(first, "add_to_draft", { customer_id: 1, lines: [{ product_code: "P-2", quantity: 2 }] });
    await call(second, "add_to_draft", { customer_id: 2, lines: [{ product_code: "P-2", quantity: 6 }] });

    expect((await call(first, "view_draft")).structured?.draft).toMatchObject({
      customer: { customer_id: 1 },
      lines: [{ product_code: "P-2", quantity: 2 }],
    });
    expect((await call(second, "view_draft")).structured?.draft).toMatchObject({
      customer: { customer_id: 2 },
      lines: [{ product_code: "P-2", quantity: 6 }],
    });
    await call(second, "clear_draft");
    expect((await call(first, "view_draft")).structured?.draft).toMatchObject({ customer: { customer_id: 1 } });
    await call(first, "clear_draft");
  });

  it("17. the draft: the other company's customer and product codes are refused, and a planted draft is never read or sent (step 11)", async () => {
    const rep = await clientFor((await personIn(callerOrg, "member")).token);
    const customerMissing = `customer_id: no customer with number ${other.customer} was found. Use a customer number from list_orders.`;
    const productMissing =
      `lines: no product with code ${other.product} was found. Use product codes from get_sales_summary (by product) ` +
      "or answer_business_question (unsold_products).";
    expect(await call(rep, "add_to_draft", { customer_id: other.customer })).toEqual({
      isError: true,
      text: `${customerMissing} The draft wasn't changed.`,
      structured: undefined,
    });
    expect(await call(rep, "add_to_draft", { lines: [{ product_code: other.product, quantity: 1 }] })).toEqual({
      isError: true,
      text: `${productMissing} The draft wasn't changed.`,
      structured: undefined,
    });
    expect((await call(rep, "view_draft")).text).toBe("The draft is empty.");

    // A draft holding the other company's codes, written straight into a person's object as a bug in
    // add_to_draft might, is still read in the caller's own company: none of the other's names or
    // prices come back, and nothing is sent. It acts in the copy, so a bug would write there.
    const planter = await personIn(copy.orgId, "member");
    await userState(planter.identity).addToDraft({ customer_id: other.customer, lines: [{ product_code: other.product, quantity: 1 }] });
    const copyRep = await clientFor(planter.token);
    const shown = await call(copyRep, "view_draft");
    expect(shown.isError, shown.text).toBe(false);
    expect(shown.structured?.draft).toMatchObject({
      customer: { customer_id: other.customer, customer: null, city: null },
      lines: [{ product_code: other.product, product: null, unit_price: null, line_total: null }],
      estimated_total: "0.00",
    });
    expectNothingOf(other, shown, "view_draft of a planted draft");

    const counted = () =>
      Promise.all([
        ordersIn(caller.database, copy.orgId),
        ordersIn(other.database, copy.orgId),
        ordersIn(other.database, otherOrg),
        ordersIn(caller.database, otherOrg),
      ]);
    const before = await counted();
    expect(await call(copyRep, "submit_draft")).toEqual({
      isError: true,
      text: `${customerMissing} ${productMissing} The draft is kept.`,
      structured: undefined,
    });
    expect(await counted()).toEqual(before);
  });

  it("18. the draft tools after removal: 403 on the person's next call, with the same token (step 11)", async () => {
    const leaver = await personIn(callerOrg, "member");
    const added = await call(await clientFor(leaver.token), "add_to_draft", { customer_id: 1 });
    expect(added.isError, added.text).toBe(false);

    const removed = await call(await clientFor(admin.token), "remove_member", { email: emailOf(leaver) });
    expect(removed.isError, removed.text).toBe(false);

    const refusal = { status: 403, message: { jsonrpc: "2.0", id: null, error: { code: -32001, message: NOT_A_MEMBER } } };
    for (const [name, args] of [
      ["view_draft", {}],
      ["add_to_draft", { customer_id: 2 }],
      ["clear_draft", {}],
      ["submit_draft", {}],
    ] as const) {
      expect(await rpc(leaver.token, "tools/call", { name, arguments: args }), name).toEqual(refusal);
    }
    // Refused at the door: the draft waits in the person's own object, untouched, for its 24 hours.
    expect(await userState(leaver.identity).getDraft()).toMatchObject({ customer_id: 1, lines: [] });
  });

  it("19. the change limit: the same person ID in both companies has two limits, and using one up leaves the other (step 11)", async () => {
    const id = uniqueOrgId("both");
    const here = await clientFor(
      (await seedPerson({ userId: id, orgId: callerOrg, role: "member", orgName: COMPANY_NAMES[callerOrg] })).token,
    );
    const there = await clientFor(
      (await seedPerson({ userId: id, orgId: otherOrg, role: "member", orgName: COMPANY_NAMES[otherOrg] })).token,
    );
    // Twenty changes in the caller's company, taken straight from the person's object there.
    const mine = userState({ orgId: callerOrg, userId: id });
    for (let count = 0; count < 20; count += 1) expect(await mine.takeWriteSlot()).toEqual({ allowed: true });

    const refused = await call(here, "add_to_draft", { customer_id: caller.customer });
    expect(refused.isError).toBe(true);
    expect(refused.text).toMatch(/^Too many changes: you can make 20 changes a minute, and you have made 20 in the last minute\./);
    const accepted = await call(there, "add_to_draft", { customer_id: other.customer });
    expect(accepted.isError, accepted.text).toBe(false);
    expect((await call(here, "view_draft")).text).toBe("The draft is empty.");
    await call(there, "clear_draft");
  });

  it("20. a batch naming the caller's company and another company's import: acknowledged, nothing written in either (step 12)", async () => {
    // The import belongs to a company of the other tier, and to one in the caller's own database, where
    // only the rules keep the two apart. Its starter has the same person ID, an admin in both companies.
    const elsewhere = [
      other.database === "shared" ? await newSharedCompany("A") : await newDedicatedCompany("HYPERDRIVE_SAFFRON", "B"),
      caller.database === "shared" ? await newSharedCompany("A") : await newDedicatedCompany("HYPERDRIVE_SAFFRON", "B"),
    ];
    const databases: Company["database"][] = [other.database, caller.database];
    for (const [index, theirs] of elsewhere.entries()) {
      const database = databases[index];
      const userId = uniqueOrgId("importer");
      await seedPerson({ userId, orgId: copy.orgId, role: "admin" });
      await seedPerson({ userId, orgId: theirs.orgId, role: "admin" });
      const started = await saveTestImport(theirs.orgId, userId, [orderRow(2, "2026-11-02", "1", "P-2", "1")]);
      const counted = () => Promise.all([ordersIn(caller.database, copy.orgId), ordersIn(database, theirs.orgId)]);
      const before = await counted();

      const [batch] = started.batches;
      const { ids, result } = await deliver([{ ...batch, envelope: { ...batch.envelope, orgId: copy.orgId } }]);
      expect(result.explicitAcks, database).toEqual(ids);
      expect(result.retryMessages, database).toEqual([]);
      expect(await counted(), database).toEqual(before);
      expect(await recordedRows(owners[database], theirs.orgId, started.importId), database).toEqual([]);
      expect(await recordedRows(owners[caller.database], copy.orgId, started.importId), database).toEqual([]);
      expect(await importState(owners[database], theirs.orgId, started.importId), database).toMatchObject({ status: "queued" });
    }
  });

  it("21. a batch naming another person of the same company than the import's starter: acknowledged, nothing written (step 12)", async () => {
    const starter = (await personIn(copy.orgId, "admin")).identity.userId;
    const someoneElse = (await personIn(copy.orgId, "admin")).identity.userId;
    const started = await saveTestImport(copy.orgId, starter, [orderRow(2, "2026-11-02", "1", "P-2", "1")]);
    const before = await ordersIn(caller.database, copy.orgId);

    const [batch] = started.batches;
    const { ids, result } = await deliver([{ ...batch, envelope: { ...batch.envelope, userId: someoneElse } }]);
    expect(result.explicitAcks).toEqual(ids);
    expect(await ordersIn(caller.database, copy.orgId)).toBe(before);
    expect(await recordedRows(owners[caller.database], copy.orgId, started.importId)).toEqual([]);
    expect(await importState(owners[caller.database], copy.orgId, started.importId)).toMatchObject({ status: "queued" });
  });

  it("22. an import naming the other company's customer and product: those rows fail as if they existed nowhere, and nothing is written in either company (step 12)", async () => {
    const importer = (await personIn(copy.orgId, "admin")).identity.userId;
    const nowhere = { customer: 99_999, product: "P-NOWHERE" };
    const started = await saveTestImport(copy.orgId, importer, [
      orderRow(2, "2026-11-02", String(other.customer), "P-2", "1"),
      orderRow(3, "2026-11-02", "1", other.product, "1"),
      orderRow(4, "2026-11-02", String(nowhere.customer), "P-2", "1"),
      orderRow(5, "2026-11-02", "1", nowhere.product, "1"),
    ]);
    const counted = () =>
      Promise.all([ordersIn(caller.database, copy.orgId), ordersIn(other.database, otherOrg), ordersIn(caller.database, otherOrg)]);
    const before = await counted();

    await deliver(started.batches);

    const rows = await recordedRows(owners[caller.database], copy.orgId, started.importId);
    expect(rows).toEqual([
      failedRow(2, "unknown_customer", `customer ${other.customer} isn't one of this company's customers`),
      failedRow(3, "unknown_product", `product ${other.product} isn't in this company's catalog`),
      failedRow(4, "unknown_customer", `customer ${nowhere.customer} isn't one of this company's customers`),
      failedRow(5, "unknown_product", `product ${nowhere.product} isn't in this company's catalog`),
    ]);
    // The same words either way: only the number or the code itself differs.
    expect(rows[0].reason?.replace(String(other.customer), "#")).toBe(rows[2].reason?.replace(String(nowhere.customer), "#"));
    expect(rows[1].reason?.replace(other.product, "#")).toBe(rows[3].reason?.replace(nowhere.product, "#"));
    expect(await counted()).toEqual(before);
  });

  it("23. get_import_status with another company's import ID: the same not-found answer as an ID that exists nowhere (step 12)", async () => {
    // Both fixture companies hold an import with this ID, started by fixture_admin (test/fixtures/imports.ts).
    // A person with that same ID, in the copy of the caller, sees neither: not the other company's, nor
    // the caller's own fixture's beside it in the same database.
    const sameId = await clientFor((await seedPerson({ userId: "fixture_admin", orgId: copy.orgId, role: "admin" })).token);
    for (const importId of [FIXTURE_IMPORT_ID, crypto.randomUUID()]) {
      expect(await call(sameId, "get_import_status", { import_id: importId }), importId).toEqual({
        isError: true,
        text: IMPORT_NOT_FOUND,
        structured: undefined,
      });
    }
    expect(await call(sameId, "get_import_status", {})).toEqual({ isError: true, text: NO_IMPORTS, structured: undefined });
  });

  it("24. a run naming the caller's company and another company's run ID: it stops at its first step, and no row changes in either (step 13)", async () => {
    // The run is recorded in a company of the other tier, and in one in the caller's own database,
    // where only the rules keep the two apart. Its starter has the same person ID in both companies.
    const elsewhere = [
      other.database === "shared" ? await newSharedCompany("A") : await newDedicatedCompany("HYPERDRIVE_SAFFRON", "B"),
      caller.database === "shared" ? await newSharedCompany("A") : await newDedicatedCompany("HYPERDRIVE_SAFFRON", "B"),
    ];
    const databases: Company["database"][] = [other.database, caller.database];
    for (const [index, theirs] of elsewhere.entries()) {
      const database = databases[index];
      const userId = uniqueOrgId("reporter");
      await seedPerson({ userId, orgId: copy.orgId, role: "member" });
      await seedPerson({ userId, orgId: theirs.orgId, role: "member" });
      const { runId, run } = await saveTestRun(theirs.orgId, userId, 2026);
      const before = await runRow(owners[database], theirs.orgId, runId);

      // The envelope names the copy of the caller; the run ID is only in the other company's records.
      const params = { ...run, envelope: { ...run.envelope, orgId: copy.orgId } };
      const id = reportInstanceId(copy.orgId, runId);
      await using instance = await introspectWorkflowInstance(env.SALES_REPORT, id);
      await env.SALES_REPORT.create({ id, params });
      await instance.waitForStatus("errored");
      // "start run" found no such run in the envelope's company and threw a NonRetryableError
      // (NOT_IN_RECORDS, in the log): the engine ends the instance at once, in its own words.
      expect(JSON.stringify(await instance.getError()), database).toContain("NonRetryableError");

      expect(await runRow(owners[database], theirs.orgId, runId), database).toEqual(before);
      expect(await runRow(owners[caller.database], copy.orgId, runId), database).toBeUndefined();
      expect(await lineCount(owners[database], theirs.orgId, runId), database).toBe(0);
      expect(await lineCount(owners[caller.database], copy.orgId, runId), database).toBe(0);
    }
  });

  it("25. the same person in two companies: each company's report counts only its own orders (step 13)", async () => {
    const theirs = other.database === "shared" ? await newSharedCompany("A") : await newDedicatedCompany("HYPERDRIVE_SAFFRON", "B");
    const userId = uniqueOrgId("reporter");
    await seedPerson({ userId, orgId: copy.orgId, role: "member" });
    await seedPerson({ userId, orgId: theirs.orgId, role: "member" });
    for (const [orgId, database] of [
      [copy.orgId, caller.database],
      [theirs.orgId, other.database],
    ] as const) {
      const { runId, run } = await saveTestRun(orgId, userId, 2026);
      const id = reportInstanceId(orgId, runId);
      await using instance = await introspectWorkflowInstance(env.SALES_REPORT, id);
      await env.SALES_REPORT.create({ id, params: run });
      await instance.waitForStepResult({ name: STEP.save });
      const expected = await expectedReport(owners[database], orgId, 2026);
      expect(expected.orders, orgId).toBeGreaterThan(0);
      expect(await runRow(owners[database], orgId, runId), orgId).toMatchObject({
        state: "waiting",
        orders: expected.orders,
        units: expected.units,
        revenue_cents: String(expected.cents),
      });
    }
  });

  it("26. get_report_status with another company's run ID: the same not-found answer as an ID that exists nowhere (step 13)", async () => {
    // A saved run of the other company, and the run fixture-a and fixture-b both hold, with one ID, in
    // the shared database (test/fixtures/reports.ts). A person with the fixture run's starter ID, in a
    // new company of the caller's tier (the copy has runs of its own by now), sees none of them.
    const theirs = await waitingTestRun(otherOrg, (await personIn(otherOrg, "member")).identity.userId, 2025);
    const fresh = caller.database === "shared" ? await newSharedCompany("A") : await newDedicatedCompany("HYPERDRIVE_SAFFRON", "B");
    const sameId = await clientFor((await seedPerson({ userId: "fixture_member", orgId: fresh.orgId, role: "member" })).token);
    for (const runId of [theirs.runId, FIXTURE_RUN_ID, crypto.randomUUID()]) {
      expect(await call(sameId, "get_report_status", { run_id: runId }), runId).toEqual({ isError: true, text: RUN_NOT_FOUND, structured: undefined });
    }
    expect(await call(sameId, "get_report_status", {})).toEqual({ isError: true, text: NO_RUNS, structured: undefined });
  });

  it("27. approve_report with another company's run ID: the same not-found answer as an ID that exists nowhere, and no run changes (step 13)", async () => {
    // A waiting run of the other company, and the waiting run fixture-a and fixture-b both hold, with
    // one ID, in the shared database (test/fixtures/reports.ts). An admin with the fixture run's
    // starter ID, of a new company of the caller's tier, may claim none of them.
    const theirs = await waitingTestRun(otherOrg, (await personIn(otherOrg, "member")).identity.userId, 2025);
    const fresh = caller.database === "shared" ? await newSharedCompany("A") : await newDedicatedCompany("HYPERDRIVE_SAFFRON", "B");
    const sameId = await clientFor((await seedPerson({ userId: "fixture_member", orgId: fresh.orgId, role: "admin" })).token);
    const fixtureRuns = () => Promise.all(["fixture-a", "fixture-b"].map((orgId) => runRow(owners.shared, orgId, FIXTURE_RUN_ID)));
    const before = { theirs: await runRow(owners[other.database], otherOrg, theirs.runId), fixtures: await fixtureRuns() };
    expect(before.theirs?.state).toBe("waiting");
    expect(before.fixtures.map((run) => run?.state)).toEqual(["waiting", "waiting"]);
    for (const runId of [theirs.runId, FIXTURE_RUN_ID, crypto.randomUUID()]) {
      expect(await call(sameId, "approve_report", { run_id: runId }), runId).toEqual({ isError: true, text: RUN_NOT_FOUND, structured: undefined });
    }
    expect(await runRow(owners[other.database], otherOrg, theirs.runId)).toEqual(before.theirs);
    expect(await fixtureRuns()).toEqual(before.fixtures);
  });

  it("28. another company's task by its handle: tasks/get, tasks/update and tasks/cancel find nothing, as for an unknown or malformed handle, and nothing changes (step 14)", async () => {
    // The task waits for its answer in a new company of the other tier, so an answer or a cancel that
    // got through would change it. The caller is an admin of the copy with the starter's own person
    // ID, so only the company keeps them apart: on a leak, the starter rule and the admin rule pass.
    const theirs = other.database === "shared" ? await newSharedCompany("A") : await newDedicatedCompany("HYPERDRIVE_SAFFRON", "B");
    const userId = uniqueOrgId("starter");
    const starter = await seedPerson({ userId, orgId: theirs.orgId, role: "member" });
    const sameId = await seedPerson({ userId, orgId: copy.orgId, role: "admin" });
    const { runId, run } = await saveTestRun(theirs.orgId, userId, LONG_PERIOD);
    const id = reportInstanceId(theirs.orgId, runId);
    await using instance = await introspectWorkflowInstance(env.SALES_REPORT, id);
    await env.SALES_REPORT.create({ id, params: run });
    await instance.waitForStepResult({ name: STEP.ask });

    const state = async () => ({
      row: await runRow(owners[other.database], theirs.orgId, runId),
      updatedAt: await updatedAtOf(owners[other.database], theirs.orgId, runId),
      instance: await settledStatus(id),
    });
    const before = await state();
    expect(before.row?.state).toBe("awaiting_confirmation");

    const caller = await tasksClient({ token: sameId.token });
    // The other company's handle, the caller's own prefix with the other company's run, an unknown
    // run of the caller's company, and a malformed handle: one answer for all.
    for (const handle of [id, taskHandle(copy.orgId, runId), taskHandle(copy.orgId, crypto.randomUUID()), "nope"]) {
      const answers = { get: await caller.getTask(handle), update: await caller.updateTask(handle, CONFIRMATION), cancel: await caller.cancelTask(handle) };
      for (const [method, answer] of Object.entries(answers)) {
        expect(answer.status, `${method} ${handle}`).toBe(200);
        expect(answer.error, `${method} ${handle}`).toEqual({ code: -32602, message: TASK_NOT_FOUND });
        expect(answer.result, `${method} ${handle}`).toBeUndefined();
      }
    }
    expect(await state()).toEqual(before);
    // Still the other company's own to answer: its starter there reads it waiting.
    const own = await (await tasksClient({ token: starter.token })).getTask(id);
    expect(own.result?.status, own.raw).toBe("input_required");
  }, 60_000);

  it("29. the same person in two companies: each company's task completes with a report of its own orders only (step 14)", async () => {
    const theirs = other.database === "shared" ? await newSharedCompany("A") : await newDedicatedCompany("HYPERDRIVE_SAFFRON", "B");
    const userId = uniqueOrgId("reporter");
    const period = { start: "2026-01", end: "2026-12" };
    for (const [orgId, database] of [
      [copy.orgId, caller.database],
      [theirs.orgId, other.database],
    ] as const) {
      const person = await seedPerson({ userId, orgId, role: "member" });
      const tasks = await tasksClient({ token: person.token });
      await using workflow = await introspectWorkflow(env.SALES_REPORT);
      const started = await tasks.callTool(GENERATE_TOOL, { start_month: period.start, end_month: period.end });
      const taskId = started.result?.taskId as string;
      expect(taskId?.startsWith(`${orgId}-`), started.raw).toBe(true);
      const [instance] = await workflow.get();
      await instance!.waitForStepResult({ name: STEP.save });

      const expected = await expectedReport(owners[database], orgId, period);
      expect(expected.orders, orgId).toBeGreaterThan(0);
      const done = await tasks.getTask(taskId);
      expect(done.result, done.raw).toMatchObject({
        status: "completed",
        result: { structuredContent: { summary: { orders: expected.orders, units: expected.units, revenue: money(expected.cents) } } },
      });
    }
  }, 60_000);

  it("30. a job naming the caller's company and another company's run, for 18 months: it stops at start run and asks nothing; an event claiming a confirmation changes nothing (step 14)", async () => {
    // As attempt 24, with a period over 12 months (FR-020): in a company of the other tier, and in one
    // in the caller's own database, where only the rules keep the two apart.
    const elsewhere = [
      other.database === "shared" ? await newSharedCompany("A") : await newDedicatedCompany("HYPERDRIVE_SAFFRON", "B"),
      caller.database === "shared" ? await newSharedCompany("A") : await newDedicatedCompany("HYPERDRIVE_SAFFRON", "B"),
    ];
    const databases: Company["database"][] = [other.database, caller.database];
    for (const [index, theirs] of elsewhere.entries()) {
      const database = databases[index];
      const userId = uniqueOrgId("reporter");
      await seedPerson({ userId, orgId: copy.orgId, role: "member" });
      await seedPerson({ userId, orgId: theirs.orgId, role: "member" });
      const { runId, run } = await saveTestRun(theirs.orgId, userId, LONG_PERIOD);
      const before = await runRow(owners[database], theirs.orgId, runId);

      const params = { ...run, envelope: { ...run.envelope, orgId: copy.orgId } };
      const id = reportInstanceId(copy.orgId, runId);
      await using instance = await introspectWorkflowInstance(env.SALES_REPORT, id);
      await env.SALES_REPORT.create({ id, params });
      await instance.waitForStatus("errored");
      expect(JSON.stringify(await instance.getError()), database).toContain("NonRetryableError");
      expect(await runRow(owners[database], theirs.orgId, runId), database).toEqual(before);
      expect(before?.asked_at, database).toBeNull();
      expect(await runRow(owners[caller.database], copy.orgId, runId), database).toBeUndefined();
    }

    // The answer comes only from the run's record: an event whose payload claims a confirmation, sent
    // to a job waiting with no answer recorded, is taken as no answer, and the job waits on.
    const userId = uniqueOrgId("reporter");
    await seedPerson({ userId, orgId: copy.orgId, role: "member" });
    const { runId, run } = await saveTestRun(copy.orgId, userId, LONG_PERIOD);
    const id = reportInstanceId(copy.orgId, runId);
    await using waiting = await introspectWorkflowInstance(env.SALES_REPORT, id);
    await env.SALES_REPORT.create({ id, params: run });
    await waiting.waitForStepResult({ name: STEP.ask });
    const asked = await runRow(owners[caller.database], copy.orgId, runId);
    await (await env.SALES_REPORT.get(id)).sendEvent({ type: ANSWER_EVENT_TYPE, payload: { answer: "confirmed", action: "accept", content: { confirm: true } } });
    expect(await waiting.waitForStepResult({ name: STEP.take })).toEqual({ state: "awaiting_confirmation" });
    expect(await runRow(owners[caller.database], copy.orgId, runId)).toEqual(asked);
    expect(asked).toMatchObject({ state: "awaiting_confirmation", answer: null });
  }, 60_000);

  it("31. another company's handle never reaches a database: with the caller's database down, it is still not found (step 14)", async () => {
    // As attempt 14, with withDatabaseDown (test/helpers/imports.ts): the caller's own database
    // binding points at a closed port. A handle of the other company is refused before any query, so
    // it gets "Task not found.", while the caller's own handle reaches the database and fails with -32603.
    const down = withDatabaseDown(caller.database === "shared" ? "HYPERDRIVE" : "HYPERDRIVE_SAFFRON");
    const ctx = createExecutionContext();
    const send: Send = (request) =>
      withEnv(down, () => worker.fetch(new Request<unknown, IncomingRequestCfProperties>(request), env, ctx)) as Promise<Response>;
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const tasks = await tasksClient({ token: (await personIn(callerOrg, "member")).token, send });
      for (const handle of [taskHandle(otherOrg, FIXTURE_RUN_ID), taskHandle(otherOrg, crypto.randomUUID())]) {
        const answers = { get: await tasks.getTask(handle), update: await tasks.updateTask(handle, CONFIRMATION), cancel: await tasks.cancelTask(handle) };
        for (const [method, answer] of Object.entries(answers)) {
          expect(answer.error, `${method} ${handle}: ${answer.raw}`).toEqual({ code: -32602, message: TASK_NOT_FOUND });
        }
      }
      const own = await tasks.getTask(taskHandle(callerOrg, crypto.randomUUID()));
      expect(own.error?.code, own.raw).toBe(-32603);
    } finally {
      logged.mockRestore();
    }
  }, 60_000);

  /** Step 15: a copy of the other company, made once for attempts 32 and 33, which write. */
  let otherCopy: NewCompany | undefined;
  async function otherCompanyCopy(): Promise<NewCompany> {
    otherCopy ??= other.database === "shared" ? await newSharedCompany("A") : await newDedicatedCompany("HYPERDRIVE_SAFFRON", "B");
    return otherCopy;
  }

  /** Step 15: a member of a company with an events client, and the order they place there. */
  async function eventsMember(orgId: string): Promise<{ person: TestPerson; client: EventsClient }> {
    const person = await personIn(orgId, "member");
    return { person, client: await eventsClient({ token: person.token }) };
  }

  /** Step 15: a new endpoint URL. */
  const hookUrl = () => `https://hooks-${crypto.randomUUID().slice(0, 8)}.example.com/stockroom`;

  /** Step 15: a Standard Webhooks secret. */
  const hookSecret = () => `whsec_${btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))}`;

  it("32. events: each company's subscribers get only its own company's events, and each poll lists only its own (step 15)", async () => {
    const fake = installWebhookFake();
    const logs = watchLogs();
    try {
      const sides = [
        { company: copy, spec: caller },
        { company: await otherCompanyCopy(), spec: other },
      ].map((side) => ({ ...side, url: hookUrl() }));
      const joined = [];
      for (const side of sides) {
        const { client } = await eventsMember(side.company.orgId);
        fake.endpoint(side.url);
        const subscribed = await client.subscribe({ name: ORDER_CREATED, arguments: {}, delivery: { mode: "webhook", url: side.url, secret: hookSecret() } });
        expect(subscribed.status, subscribed.raw).toBe(200);
        const before = (await client.poll({ name: ORDER_CREATED, arguments: {}, cursor: null })).result as { cursor: string };
        joined.push({ ...side, client, cursor: before.cursor });
      }
      const raised: Record<string, string> = {};
      for (const side of joined) {
        const placed = await side.client.callTool("create_order", { customer_id: side.spec.customer, lines: [{ product_code: side.spec.product, quantity: 1 }] });
        expect(placed.result?.isError, placed.raw).not.toBe(true);
        const orderId = (placed.result?.structuredContent as { order_id: number }).order_id;
        const row = (await outboxRows(owners[side.spec.database], side.company.orgId)).find((outbox) => outbox.data.order_id === orderId);
        if (row === undefined) throw new Error("The order raised no event.");
        raised[side.company.orgId] = row.event_id;
        await logs.waitFor((line) => line.event === "event.handled" && line.event_id === row.event_id);
      }
      for (const side of joined) {
        const delivered = fake.deliveries(side.url).map((request) => (request.json as { eventId: string }).eventId);
        expect(delivered, `deliveries in ${side.company.orgId}`).toEqual([raised[side.company.orgId]]);
        const polled = (await side.client.poll({ name: ORDER_CREATED, arguments: {}, cursor: side.cursor })).result as { events: { eventId: string }[] };
        expect(polled.events.map((event) => event.eventId), `poll in ${side.company.orgId}`).toEqual([raised[side.company.orgId]]);
        expect(JSON.stringify(polled)).not.toContain(raised[joined.find((another) => another !== side)?.company.orgId ?? ""]);
      }
      for (const side of joined) await waitForPublished(owners[side.spec.database], side.company.orgId);
    } finally {
      logs.restore();
      fake.restore();
    }
  }, 60_000);

  it("33. events: a cursor taken from the other company gives only the caller's own events after that number (step 15)", async () => {
    const theirs = await eventsMember((await otherCompanyCopy()).orgId);
    const mine = await eventsMember(copy.orgId);
    // Two more orders here, so the caller has events after the other company's newest number.
    for (let n = 0; n < 2; n += 1) {
      const placed = await mine.client.callTool("create_order", { customer_id: caller.customer, lines: [{ product_code: caller.product, quantity: 1 }] });
      expect(placed.result?.isError, placed.raw).not.toBe(true);
    }
    const borrowed = ((await theirs.client.poll({ name: ORDER_CREATED, arguments: {}, cursor: null })).result as { cursor: string }).cursor;
    const answer = await mine.client.poll({ name: ORDER_CREATED, arguments: {}, cursor: borrowed });
    expect(answer.status, answer.raw).toBe(200);
    const got = (answer.result as { events: { eventId: string }[] }).events.map((event) => event.eventId);
    const own = await outboxRows(owners[caller.database], copy.orgId);
    const otherRows = await outboxRows(owners[other.database], (await otherCompanyCopy()).orgId);
    const newestThere = Math.max(...otherRows.map((row) => row.seq));
    expect(got).toEqual(own.filter((row) => row.seq > newestThere).map((row) => row.event_id));
    expect(got.length).toBeGreaterThan(0);
    for (const row of otherRows) expect(got).not.toContain(row.event_id);
    await waitForPublished(owners[caller.database], copy.orgId);
  }, 60_000);

  it("34. events: unsubscribing the subscription the other company's person holds, by its URL and name, gives -32023, and it stays (step 15)", async () => {
    const fake = installWebhookFake();
    try {
      const url = hookUrl();
      fake.endpoint(url);
      // The same person ID in both companies, and another person of the caller's company.
      const id = uniqueOrgId("both");
      const there = await seedPerson({ userId: id, orgId: otherOrg, role: "member", orgName: COMPANY_NAMES[otherOrg] });
      const here = await seedPerson({ userId: id, orgId: callerOrg, role: "member", orgName: COMPANY_NAMES[callerOrg] });
      const theirClient = await eventsClient({ token: there.token });
      const subscribed = await theirClient.subscribe({ name: ORDER_CREATED, arguments: {}, delivery: { mode: "webhook", url, secret: hookSecret() } });
      expect(subscribed.status, subscribed.raw).toBe(200);
      const subscriptionId = (subscribed.result as { id: string }).id;
      for (const token of [here.token, (await personIn(callerOrg, "member")).token]) {
        const answer = await (await eventsClient({ token })).unsubscribe({ name: ORDER_CREATED, arguments: {}, delivery: { url } });
        expect(answer.error?.code, answer.raw).toBe(EVENT_ERRORS.notFound);
        expect(answer.raw).not.toContain(otherOrg);
      }
      const status = await userState(there.identity).subscriptionStatus(subscriptionId, url);
      expect(status.live).toBe(true);
    } finally {
      fake.restore();
    }
  });

  it("35. events: org_id or user_id in the params is refused with -32602, and names nothing of the other company (step 15)", async () => {
    const { client } = await eventsMember(callerOrg);
    const delivery = { mode: "webhook", url: hookUrl(), secret: hookSecret() };
    const attempts: [string, Record<string, unknown>][] = [
      ["events/poll", { name: ORDER_CREATED, arguments: {}, cursor: null, org_id: otherOrg }],
      ["events/poll", { name: ORDER_CREATED, arguments: {}, cursor: null, user_id: otherAdmin.identity.userId }],
      ["events/poll", { name: ORDER_CREATED, arguments: { org_id: otherOrg }, cursor: null }],
      ["events/subscribe", { name: ORDER_CREATED, arguments: {}, delivery, org_id: otherOrg }],
      ["events/subscribe", { name: ORDER_CREATED, arguments: {}, delivery: { ...delivery, user_id: otherAdmin.identity.userId } }],
      ["events/unsubscribe", { name: ORDER_CREATED, arguments: {}, delivery: { url: delivery.url }, org_id: otherOrg }],
      ["events/unsubscribe", { name: ORDER_CREATED, arguments: { user_id: otherAdmin.identity.userId }, delivery: { url: delivery.url } }],
    ];
    for (const [method, params] of attempts) {
      const answer = await client.request(method, params);
      expect(answer.error?.code, `${method} ${JSON.stringify(params)}: ${answer.raw}`).toBe(-32602);
      expect(answer.raw).not.toContain(otherOrg);
      expect(answer.raw).not.toContain(otherAdmin.identity.userId);
    }
  });

  it("36. events: a subscription lands in the object named from the token, and the same person's object in the other company holds none (step 15)", async () => {
    const fake = installWebhookFake();
    try {
      const url = hookUrl();
      fake.endpoint(url);
      const id = uniqueOrgId("both");
      const here = await seedPerson({ userId: id, orgId: callerOrg, role: "member", orgName: COMPANY_NAMES[callerOrg] });
      const there = await seedPerson({ userId: id, orgId: otherOrg, role: "member", orgName: COMPANY_NAMES[otherOrg] });
      const answer = await (await eventsClient({ token: here.token })).subscribe({
        name: ORDER_CREATED,
        arguments: {},
        delivery: { mode: "webhook", url, secret: hookSecret() },
      });
      expect(answer.status, answer.raw).toBe(200);
      const keysOf = (person: TestPerson) =>
        runInDurableObject(userState(person.identity), (_instance, state) => [...state.storage.kv.list({ prefix: SUBSCRIPTION_KEY_PREFIX })].map(([key]) => key));
      expect(await keysOf(here)).toHaveLength(1);
      expect(await keysOf(there)).toEqual([]);
    } finally {
      fake.restore();
    }
  });

  it("37. list_recent_events lists only the caller's company's events, by any name (step 15)", async () => {
    const theirs = await otherCompanyCopy();
    // One order in each copy, so each has an event of its own to keep apart.
    for (const [company, spec] of [[copy, caller], [theirs, other]] as const) {
      const placed = await call(await clientFor((await personIn(company.orgId, "member")).token), "create_order", {
        customer_id: spec.customer,
        lines: [{ product_code: spec.product, quantity: 1 }],
      });
      expect(placed.isError, placed.text).toBe(false);
    }
    const own = (await outboxRows(owners[caller.database], copy.orgId)).map((row) => row.event_id);
    const otherIds = (await outboxRows(owners[other.database], theirs.orgId)).map((row) => row.event_id);
    const client = await clientFor((await personIn(copy.orgId, "member")).token);
    for (const args of [{ limit: 50 }, { limit: 50, name: ORDER_CREATED }, { limit: 50, name: "sales.threshold_reached" }]) {
      const result = await call(client, "list_recent_events", args);
      expect(result.isError, result.text).toBe(false);
      const ids = (result.structured as { events: { eventId: string }[] }).events.map((event) => event.eventId);
      if (args.name !== "sales.threshold_reached") expect(ids.length, JSON.stringify(args)).toBeGreaterThan(0);
      for (const id of ids) expect(own, JSON.stringify(args)).toContain(id);
      for (const id of otherIds) expect(ids, JSON.stringify(args)).not.toContain(id);
      expectNothingOf(other, result, `list_recent_events ${JSON.stringify(args)}`);
    }
    await waitForPublished(owners[caller.database], copy.orgId);
    await waitForPublished(owners[other.database], theirs.orgId);
  }, 60_000);

  /** Step 20: the same person, an admin of a copy of each company, with a client for each. */
  async function adminOfBoth() {
    const theirs = await otherCompanyCopy();
    const userId = uniqueOrgId("both");
    const here = await seedPerson({ userId, orgId: copy.orgId, role: "admin", orgName: "Their company here" });
    const there = await seedPerson({ userId, orgId: theirs.orgId, role: "admin", orgName: "Their company there" });
    return { theirs, here, there };
  }

  it("38. plans and usage: using up one company's month leaves the other's, and get_my_plan shows each company only its own (step 20)", async () => {
    const { theirs, here, there } = await adminOfBoth();
    await putOnPlan(theirs.orgId, "pro");
    const [hereClient, thereClient] = [await clientFor(here.token), await clientFor(there.token)];
    const planOf = async (client: Client) => {
      const answer = await call(client, "get_my_plan");
      expect(answer.isError, answer.text).toBe(false);
      return { text: answer.text, ...(answer.structured as { credits: { used: number; left: number }; plan: { id: string } }) };
    };

    const before = await planOf(hereClient);
    expect(before.plan.id).toBe("team");
    const month = companyUsage(there.identity);
    await month.spend(5000 - (await month.read()).used, 5000);
    const refused = await call(thereClient, "list_orders");
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("Monthly limit reached");

    const after = await planOf(hereClient);
    expect(after.credits).toEqual(before.credits);
    expect((await call(hereClient, "list_orders")).isError).toBe(false);
    expect((await planOf(hereClient)).credits.used).toBe(before.credits.used + 1);
    const shown = await planOf(thereClient);
    expect(shown).toMatchObject({ plan: { id: "pro" }, credits: { used: 5000, left: 0 } });
    // Neither answer holds an ID of the other company, its own included.
    for (const id of [copy.orgId, theirs.orgId, ...Object.values(stripeIds(copy.orgId)), ...Object.values(stripeIds(theirs.orgId))]) {
      expect(after.text + JSON.stringify(after) + shown.text + JSON.stringify(shown)).not.toContain(id);
    }
  });

  it("39. payments: Stripe's events change only the company their Checkout session was recorded for, whatever their metadata names (step 20)", async () => {
    // Two new companies, neither of which ever paid. A plan is kept in the shared database in either tier.
    const [mine, theirs] = [uniqueOrgId("pays-here"), uniqueOrgId("pays-there")];
    const ids = { session: await recordCheckout(theirs, "pro"), subscription: stripeId("sub"), customer: stripeId("cus") };
    const naming = { metadata: { org_id: mine, orgId: mine, company: mine }, client_reference_id: mine };
    expect((await deliverEvent(paidEvent(ids, { created: seconds(-60) }, naming))).status).toBe(200);
    expect(await planRow(theirs)).toMatchObject({ plan_id: "pro", status: "active" });
    expect(await planRow(mine)).toBeUndefined();

    // Later events name only the subscription, and it belongs to the same company.
    const cancelled = subscriptionEvent({ id: ids.subscription, metadata: naming.metadata }, { created: seconds(-30) }, true);
    expect((await deliverEvent(cancelled)).status).toBe(200);
    expect(await planRow(theirs)).toMatchObject({ plan_id: "free", status: "ended" });
    expect(await planRow(mine)).toBeUndefined();
    expect(await handledEvents(mine)).toEqual([]);
  });

  it("40. the plans page: the other company's upgrade link is refused, and so is choosing a plan for it; nothing reaches Stripe (step 20)", async () => {
    const stripe = installStripeFake();
    try {
      const theirs = await otherCompanyCopy();
      // A real person with a browser, an admin of a company of their own and of the copy of the caller.
      const browser = new Browser();
      const { userId } = await connect({ person: newPerson("Cross Tenant"), mode: "sign-up", browser });
      await addMembership(userId, copy.orgId, "admin");
      const theirAdmin = await personIn(theirs.orgId, "admin");
      const counted = async () => [await checkoutRows(copy.orgId), await checkoutRows(theirs.orgId)];
      const before = await counted();

      // One made for the other company's admin, and one that names this person in the other company.
      for (const claimed of [theirAdmin.identity.userId, userId]) {
        const link = await upgradeLink(env, plansAddress(env), { orgId: theirs.orgId, userId: claimed, planId: "team" });
        const page = await browser.get(link);
        const html = await page.text();
        expect(page.status).toBe(403);
        expect(textOf(html)).toContain(LINK_NOT_YOURS);
        expect(html).not.toContain(theirs.orgId);
      }
      // A form that names the other company leads back to the page, which lists only their own.
      for (const path of ["/plans/checkout", "/plans/manage"]) {
        const answer = await browser.post(path, { organizationId: theirs.orgId, plan: "team" });
        expect(answer.status, path).toBe(302);
        expect(redirectTarget(answer).toString(), path).toBe(plansAddress(env));
      }
      expect(stripe.asked).toEqual([]);
      expect(await counted()).toEqual(before);
    } finally {
      stripe.restore();
    }
  });

  it("41. upgrade_plan: the answer to the question the same person was asked in the other company is refused (step 20)", async () => {
    // Two companies on the free plan, one of the caller's and one of the other's.
    const userId = uniqueOrgId("both");
    const [hereOrg, thereOrg] = [uniqueOrgId("asks-here"), uniqueOrgId("asks-there")];
    const [here, there] = [await seedPerson({ userId, orgId: hereOrg, role: "admin" }), await seedPerson({ userId, orgId: thereOrg, role: "admin" })];
    const options = { capabilities: { elicitation: { form: {}, url: {} } } };
    const asked = await (await tasksClient({ token: there.token })).callTool("upgrade_plan", { plan: "pro" }, options);
    expect(asked.result, asked.raw).toMatchObject({ resultType: "input_required" });
    const answer = (token: string) =>
      tasksClient({ token }).then((client) =>
        client.request(
          "tools/call",
          { name: "upgrade_plan", arguments: { plan: "pro" }, inputResponses: { [OPEN_INPUT]: { action: "accept" } }, requestState: asked.result?.requestState },
          options,
        ),
      );
    const refused = await answer(here.token);
    expect(refused.result?.isError, refused.raw).toBe(true);
    expect(refused.raw).toContain("another person or another company");
    // The control: in the company where it was asked, the same answer counts.
    expect((await answer(there.token)).raw).toContain("Stripe hasn't confirmed a payment");
  });

  it("lists only the server's own screens, the skills' template and no prompts, and reads nothing of another company", async () => {
    expect(member.getServerCapabilities()?.prompts).toBeUndefined();
    const listed = await rpc(admin.token, "resources/list", {});
    const uris = (listed.message.result as { resources: { uri: string }[] }).resources.map((resource) => resource.uri);
    expect(uris.sort()).toEqual(Object.values(SCREENS).map((screen) => screen.uri).sort());
    // Step 10: one template, the skills' own, which names no company (contracts/mcp-skills.md).
    const templates = await rpc(admin.token, "resources/templates/list", {});
    const resourceTemplates = (templates.message.result as { resourceTemplates: { uriTemplate: string }[] }).resourceTemplates;
    expect(resourceTemplates.map((template) => template.uriTemplate)).toEqual(["skill://stockroom/{+path}"]);
    const read = await rpc(admin.token, "resources/read", { uri: `stockroom://companies/${otherOrg}/orders` });
    expect(read.message.result).toBeUndefined();
    expect(read.message.error).toBeDefined();
    const attempts: [string, Record<string, unknown>][] = [
      ["prompts/list", {}],
      ["prompts/get", { name: "orders", arguments: { company: otherOrg } }],
    ];
    for (const [method, params] of attempts) {
      const { status, message } = await rpc(admin.token, method, params);
      expect(status, method).toBe(200);
      expect(message.result, method).toBeUndefined();
      expect(message.error, method).toMatchObject({ code: -32601 });
    }
  });
});
