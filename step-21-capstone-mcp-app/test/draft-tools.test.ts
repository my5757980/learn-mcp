import type { Client } from "@modelcontextprotocol/client";
import { createExecutionContext, runInDurableObject } from "cloudflare:test";
import { env, withEnv } from "cloudflare:workers";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { DatabaseUnavailableError, OrderOutcomeUnknownError } from "../src/sales/db";
import { NotFoundError } from "../src/sales/orders";
import { todayUtc } from "../src/sales/periods";
import { type BeginResult, SEND_TIMEOUT_MS, type UserState } from "../src/state/user-state";
import { userState } from "../src/state/user-state-client";
import type { TenantContext, Tier } from "../src/tenant";
import { TenantSetupError } from "../src/tenancy/router";
import { saveOrder } from "../src/tools/create-order";
import { sendDraft } from "../src/tools/submit-draft";
import { type Send, call, connectClient } from "./helpers/mcp-client";
import { ownerClient, saffronOwnerClient, uniqueOrgId } from "./helpers/pg";
import type { TestPerson } from "./helpers/seed";
import { type NewCompany, SHARED_ORG, newDedicatedCompany, newSharedCompany, personIn } from "./helpers/tenancy";

// Step 11: the draft tools (specs/step-11-durable-objects/contracts/mcp-tools.md), called through a
// real MCP client by made-up people, in companies made for this file from fixture A (customers 1
// to 3, products P-1 to P-4), in both tiers. Every test uses a new person, so each starts with no
// draft.

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const customerNotFound = (number: number) =>
  `customer_id: no customer with number ${number} was found. Use a customer number from list_orders.`;
const PRODUCT_HINT = "Use product codes from get_sales_summary (by product) or answer_business_question (unsold_products).";

const opened: Client[] = [];

/** A new member of `orgId` (or a person with `role`), and a client connected as them. */
async function newRep(orgId: string, role: "member" | "admin" = "member"): Promise<{ rep: Client; person: TestPerson }> {
  const person = await personIn(orgId, role);
  const rep = await connectClient("modern", { token: person.token });
  opened.push(rep);
  return { rep, person };
}

/** A client for a new person in `orgId`, a member unless `role` says otherwise. */
async function newPersonIn(orgId: string, role: "member" | "admin" = "member"): Promise<Client> {
  return (await newRep(orgId, role)).rep;
}

/** Moves a send's mark back by more than SEND_TIMEOUT_MS, as if the Worker sending it had stopped. */
async function interruptSend(person: TestPerson): Promise<void> {
  await markRunsOut(userState(person.identity));
}

/** The same, for an object reached directly. */
async function markRunsOut(state: DurableObjectStub<UserState>): Promise<void> {
  await runInDurableObject(state, (_instance, objectState) => {
    const kv = objectState.storage.kv;
    const sending = kv.get<{ token: string; since: number }>("sending");
    if (sending === undefined) throw new Error("no send to interrupt");
    kv.put("sending", { ...sending, since: Date.now() - SEND_TIMEOUT_MS - 1 });
  });
}

/** A client whose calls reach the Worker with `overrides` in place of some of its bindings. */
async function clientWith(person: TestPerson, overrides: Partial<Env>): Promise<Client> {
  const ctx = createExecutionContext();
  const send: Send = (request) =>
    withEnv({ ...env, ...overrides }, () =>
      worker.fetch(new Request<unknown, IncomingRequestCfProperties>(request), env, ctx),
    ) as Promise<Response>;
  const client = await connectClient("modern", { token: person.token, send });
  opened.push(client);
  return client;
}

/** A Hyperdrive binding that points at a port nothing listens on, as a database that is down. */
function unreachableDatabase(): Hyperdrive {
  const broken = new URL(env.HYPERDRIVE.connectionString);
  broken.port = "1";
  return { connectionString: broken.toString() } as Hyperdrive;
}

afterAll(async () => {
  for (const client of opened) await client.close();
});

describe.each([
  { tier: "a shared company", make: () => newSharedCompany() },
  { tier: "a dedicated company", make: () => newDedicatedCompany() },
])("the draft tools in $tier (User Story 1)", ({ make }) => {
  let company: NewCompany;

  beforeAll(async () => {
    company = await make();
  });

  it("builds a draft over three calls, and each answer says what changed", async () => {
    const rep = await newPersonIn(company.orgId);

    const first = await call(rep, "add_to_draft", { customer_id: 1 });
    expect(first.isError).toBe(false);
    expect(first.structured?.changes).toEqual([{ kind: "customer", from: null, to: 1 }]);
    expect(first.text).toMatch(/^Draft updated: customer set to #1 "Ali Traders"\./);

    const second = await call(rep, "add_to_draft", { lines: [{ product_code: "P-1", quantity: 5 }] });
    expect(second.structured?.changes).toEqual([{ kind: "added", product_code: "P-1", quantity: 5 }]);
    expect(second.text).toMatch(/^Draft updated: added 5 × P-1 "Green Tea"\./);

    const third = await call(rep, "add_to_draft", {
      lines: [
        { product_code: "P-2", quantity: 3 },
        { product_code: "P-1", quantity: 8 },
      ],
    });
    expect(third.structured?.changes).toEqual([
      { kind: "added", product_code: "P-2", quantity: 3 },
      { kind: "quantity", product_code: "P-1", from: 5, to: 8 },
    ]);
    expect(third.text).toMatch(/^Draft updated: added 3 × P-2 "Basmati Rice"; P-1 quantity 5 → 8\. Draft for #1 "Ali Traders"/);
  });

  it("shows the draft with names, today's catalog prices, line totals and an estimate", async () => {
    const rep = await newPersonIn(company.orgId);
    await call(rep, "add_to_draft", {
      customer_id: 1,
      lines: [
        { product_code: "P-1", quantity: 8 },
        { product_code: "P-2", quantity: 3 },
      ],
    });

    const view = await call(rep, "view_draft");
    expect(view.isError).toBe(false);
    expect(view.structured).toEqual({
      draft: {
        customer: { customer_id: 1, customer: "Ali Traders", city: "Karachi" },
        lines: [
          { product_code: "P-1", product: "Green Tea", quantity: 8, unit_price: "500.00", line_total: "4000.00" },
          { product_code: "P-2", product: "Basmati Rice", quantity: 3, unit_price: "2000.00", line_total: "6000.00" },
        ],
        estimated_total: "10000.00",
        currency: "PKR",
        updated_at: expect.stringMatching(ISO),
      },
    });
    expect(view.text).toMatch(
      /^Draft for #1 "Ali Traders", "Karachi": 8 × P-1 "Green Tea" at 500\.00 = 4,000\.00; 3 × P-2 "Basmati Rice" at 2,000\.00 = 6,000\.00\. Estimated total 10,000\.00 PKR at today's catalog prices\. Last changed \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC\.$/,
    );
  });

  it("refuses a customer or product the company doesn't have, and leaves the draft as it was", async () => {
    const rep = await newPersonIn(company.orgId);
    await call(rep, "add_to_draft", { customer_id: 1, lines: [{ product_code: "P-1", quantity: 5 }] });

    const refused = await call(rep, "add_to_draft", {
      customer_id: 99,
      lines: [
        { product_code: "P-99", quantity: 1 },
        { product_code: "P-3", quantity: 2 },
      ],
    });
    expect(refused.isError).toBe(true);
    expect(refused.text).toBe(
      `${customerNotFound(99)} lines: no product with code P-99 was found. ${PRODUCT_HINT} The draft wasn't changed.`,
    );

    const view = await call(rep, "view_draft");
    expect(view.structured?.draft).toMatchObject({
      customer: { customer_id: 1 },
      lines: [{ product_code: "P-1", quantity: 5 }],
    });
  });

  it("clears the products named, then the whole draft", async () => {
    const rep = await newPersonIn(company.orgId);
    await call(rep, "add_to_draft", {
      customer_id: 2,
      lines: [
        { product_code: "P-1", quantity: 5 },
        { product_code: "P-3", quantity: 2 },
      ],
    });

    const some = await call(rep, "clear_draft", { product_codes: ["P-3", "P-4"] });
    expect(some.isError).toBe(false);
    expect(some.structured?.changes).toEqual([
      { kind: "removed", product_code: "P-3", quantity: 2 },
      { kind: "not_in_draft", product_code: "P-4" },
    ]);
    expect(some.text).toMatch(/^Removed 2 × P-3\. P-4 wasn't in the draft\. Draft for #2 "Bano Store"/);

    const all = await call(rep, "clear_draft");
    expect(all.structured).toEqual({
      draft: { customer: null, lines: [], estimated_total: "0.00", currency: "PKR", updated_at: null },
      changes: [
        { kind: "customer", from: 2, to: null },
        { kind: "removed", product_code: "P-1", quantity: 5 },
      ],
    });
    expect(all.text).toBe("The draft was cleared. Removed: customer #2; 5 × P-1.");

    const view = await call(rep, "view_draft");
    expect(view.text).toBe("The draft is empty.");
    expect((await call(rep, "clear_draft")).text).toBe("The draft was already empty.");
  });

  it("lets an admin use the draft tools too (FR-013)", async () => {
    const admin = await newPersonIn(company.orgId, "admin");
    expect((await call(admin, "add_to_draft", { customer_id: 3 })).isError).toBe(false);
    expect((await call(admin, "view_draft")).structured?.draft).toMatchObject({
      customer: { customer_id: 3, customer: "Chand Mart", city: "Karachi" },
    });
  });
});

describe("a full draft (User Story 1, edge cases)", () => {
  it("refuses a 21st product and says what to do", async () => {
    // Fixture A has four products, so this company gets 21 more, P-10 to P-30, first.
    const company = await newSharedCompany();
    const owner = await ownerClient();
    try {
      for (let number = 10; number <= 30; number += 1) {
        await owner.query(
          "INSERT INTO public.products (org_id, product_code, name, category_code, list_price) VALUES ($1, $2, $3, 'C-1', '10.00')",
          [company.orgId, `P-${number}`, `Test product ${number}`],
        );
      }
    } finally {
      await owner.end();
    }
    const rep = await newPersonIn(company.orgId);
    const twenty = Array.from({ length: 20 }, (_, index) => ({ product_code: `P-${index + 10}`, quantity: 1 }));
    expect((await call(rep, "add_to_draft", { lines: twenty })).isError).toBe(false);

    const refused = await call(rep, "add_to_draft", { lines: [{ product_code: "P-30", quantity: 1 }] });
    expect(refused.isError).toBe(true);
    expect(refused.text).toBe(
      "The draft has 20 lines and this adds 1 new product; a draft holds at most 20. " +
        "Send it with submit_draft, or clear some lines first. The draft wasn't changed.",
    );
  });

  it("refuses an empty add_to_draft call", async () => {
    const company = await newSharedCompany();
    const rep = await newPersonIn(company.orgId);
    const refused = await call(rep, "add_to_draft", {});
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("give a customer_id, lines, or both");
  });

  it("applies changes made at the same moment one after the other, so none is lost (edge case)", async () => {
    const company = await newSharedCompany();
    const { rep, person } = await newRep(company.orgId);
    const results = await Promise.all(
      ["P-1", "P-2", "P-3", "P-4"].map((code) => call(rep, "add_to_draft", { lines: [{ product_code: code, quantity: 1 }] })),
    );
    expect(results.filter((result) => result.isError)).toEqual([]);
    const codes = (await userState(person.identity).getDraft())?.lines.map((line) => line.product_code);
    expect(codes?.sort()).toEqual(["P-1", "P-2", "P-3", "P-4"]);
  });
});

describe("the draft tools when the sales database can't be reached (contracts/mcp-tools.md, errors)", () => {
  const DOWN = String.raw`The sales database isn't reachable right now\. Try again in a moment\. \(ref [0-9a-f-]{36}\)`;

  it("changes nothing it can't check, and says whether the draft changed", async () => {
    // A dedicated company: its plan is in the shared database (step 20), which still answers, so each
    // call gets as far as the company's own.
    const company = await newDedicatedCompany();
    const { rep, person } = await newRep(company.orgId);
    // A draft, with the company's tier and settings cached, while the database answers.
    const made = await call(rep, "add_to_draft", { customer_id: 1, lines: [{ product_code: "P-1", quantity: 2 }] });
    expect(made.isError, made.text).toBe(false);
    const down = await clientWith(person, { HYPERDRIVE_SAFFRON: unreachableDatabase() });

    const added = await call(down, "add_to_draft", { lines: [{ product_code: "P-2", quantity: 1 }] });
    expect(added.text).toMatch(new RegExp(`^${DOWN} The draft wasn't changed\\.$`));
    expect((await call(down, "view_draft")).text).toMatch(new RegExp(`^${DOWN}$`));
    // A code that isn't in the draft: nothing changed, and the answer mustn't say otherwise.
    const unchanged = await call(down, "clear_draft", { product_codes: ["P-3"] });
    expect(unchanged.text).toMatch(new RegExp(`^${DOWN} Nothing in the draft changed, but it couldn't be shown: call view_draft in a moment\\.$`));
    const cleared = await call(down, "clear_draft", { product_codes: ["P-1"] });
    expect(cleared.text).toMatch(new RegExp(`^${DOWN} The draft was changed, but it couldn't be shown: call view_draft in a moment\\.$`));
    expect(await userState(person.identity).getDraft()).toMatchObject({ customer_id: 1, lines: [] });
  }, 60_000);
});

describe("the draft tools when the person's object fails (contracts/mcp-tools.md, errors)", () => {
  const REF = String.raw`\(ref [0-9a-f-]{36}\)`;

  it("changes nothing, and says so, when the object fails during a change", async () => {
    const company = await newSharedCompany();
    const { rep, person } = await newRep(company.orgId);
    // A stored draft the object's code can't read, as a fault inside the object would leave it.
    await runInDurableObject(userState(person.identity), (_instance, objectState) => {
      objectState.storage.kv.put("draft", { customer_id: 1, lines: 5, updated_at: Date.now() });
    });
    const refusal = new RegExp(`^Your draft couldn't be reached just now, so nothing was changed\\. Try again in a few seconds\\. ${REF}$`);
    expect((await call(rep, "add_to_draft", { lines: [{ product_code: "P-1", quantity: 1 }] })).text).toMatch(refusal);
    expect((await call(rep, "clear_draft", { product_codes: ["P-1"] })).text).toMatch(refusal);
  });

  it("says the draft couldn't be read when the object can't be reached", async () => {
    const company = await newSharedCompany();
    const { person } = await newRep(company.orgId);
    const unreachable = {
      getByName: () => ({
        getDraft: async () => {
          throw new Error("the object couldn't be reached");
        },
      }),
    } as unknown as DurableObjectNamespace<UserState>;
    const client = await clientWith(person, { USER_STATE: unreachable });
    expect((await call(client, "view_draft")).text).toMatch(new RegExp(`^Your draft couldn't be read just now\\. Try again in a few seconds\\. ${REF}$`));
  });
});

const BEING_SENT = "The draft is being sent right now, so nothing was changed. Wait a moment, then view it.";
const INTERRUPTED =
  "An earlier send of this draft didn't finish, so it may or may not have been recorded. " +
  "Check list_orders: if the order is there, clear the draft; if not, send it again.";

describe.each([
  { tier: "a shared company", make: () => newSharedCompany(), openOwner: () => ownerClient(), route: { kind: "shared" } as Tier },
  {
    tier: "a dedicated company",
    make: () => newDedicatedCompany(),
    openOwner: () => saffronOwnerClient(),
    route: { kind: "dedicated", binding: "HYPERDRIVE_SAFFRON" } as Tier,
  },
])("submit_draft in $tier (User Story 2)", ({ make, openOwner, route }) => {
  let company: NewCompany;
  let owner: Awaited<ReturnType<typeof ownerClient>>;

  beforeAll(async () => {
    company = await make();
    owner = await openOwner();
  });

  afterAll(async () => {
    await owner.end();
  });

  /** The company's orders: how many, and the highest number. */
  async function orders(): Promise<{ count: number; highest: number }> {
    const { rows } = await owner.query<{ count: number; highest: number }>(
      "SELECT count(*)::int AS count, coalesce(max(order_id), 0)::int AS highest FROM public.orders WHERE org_id = $1",
      [company.orgId],
    );
    return rows[0];
  }

  it("records the draft as one order: catalog prices, the next number, the person from the token", async () => {
    const { rep, person } = await newRep(company.orgId);
    await call(rep, "add_to_draft", { customer_id: 2, lines: [{ product_code: "P-2", quantity: 1 }] });
    await call(rep, "add_to_draft", { lines: [{ product_code: "P-3", quantity: 2 }] });
    const { highest } = await orders();

    const sent = await call(rep, "submit_draft");
    expect(sent.isError, sent.text).toBe(false);
    const number = highest + 1;
    const today = todayUtc();
    expect(sent.structured).toEqual({
      order_id: number,
      order_date: today,
      customer_id: 2,
      customer: "Bano Store",
      city: "Lahore",
      currency: "PKR",
      lines: [
        { product_code: "P-2", product: "Basmati Rice", quantity: 1, unit_price: "2000.00", line_total: "2000.00" },
        { product_code: "P-3", product: "Black Tea", quantity: 2, unit_price: "800.00", line_total: "1600.00" },
      ],
      total: "3600.00",
      created_at: expect.stringMatching(ISO),
    });
    expect(sent.text).toBe(
      `Order #${number} saved for "Bano Store", "Lahore", dated ${today} (PKR): ` +
        '1 × P-2 "Basmati Rice" at 2,000.00 = 2,000.00; 2 × P-3 "Black Tea" at 800.00 = 1,600.00. Total 3,600.00.',
    );
    const saved = await owner.query("SELECT created_by FROM public.orders WHERE org_id = $1 AND order_id = $2", [
      company.orgId,
      number,
    ]);
    expect(saved.rows).toEqual([{ created_by: person.identity.userId }]);

    expect((await call(rep, "view_draft")).text).toBe("The draft is empty.");
    const listed = await call(rep, "list_orders", { page_size: 1 });
    expect((listed.structured as { orders: unknown[] }).orders[0]).toMatchObject({ order_id: number, lines: 2, total: "3600.00" });
  });

  it("refuses an incomplete draft and names what is missing", async () => {
    const { rep } = await newRep(company.orgId);
    const empty = await call(rep, "submit_draft");
    expect(empty.isError).toBe(true);
    expect(empty.text).toBe("The draft is empty: it has no customer and no lines yet. Add them with add_to_draft, then send it.");

    await call(rep, "add_to_draft", { lines: [{ product_code: "P-1", quantity: 1 }] });
    expect((await call(rep, "submit_draft")).text).toBe("The draft has no customer yet. Set one with add_to_draft, then send it.");

    const { rep: other } = await newRep(company.orgId);
    await call(other, "add_to_draft", { customer_id: 1 });
    expect((await call(other, "submit_draft")).text).toBe("The draft has no lines yet. Add them with add_to_draft, then send it.");
  });

  it("refuses an order_date after today before anything is marked, and keeps an earlier date", async () => {
    const { rep, person } = await newRep(company.orgId);
    await call(rep, "add_to_draft", { customer_id: 1, lines: [{ product_code: "P-1", quantity: 1 }] });
    const today = todayUtc();
    const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

    const refused = await call(rep, "submit_draft", { order_date: tomorrow });
    expect(refused.isError).toBe(true);
    expect(refused.text).toBe(`order_date: ${tomorrow} is after today (${today}, UTC). Leave it out for today, or give an earlier date.`);
    const mark = await runInDurableObject(userState(person.identity), (_instance, objectState) => objectState.storage.kv.get("sending"));
    expect(mark).toBeUndefined();

    const earlier = await call(rep, "submit_draft", { order_date: "2026-01-15" });
    expect(earlier.isError, earlier.text).toBe(false);
    expect(earlier.structured?.order_date).toBe("2026-01-15");
  });

  it("records exactly one order when the same draft is sent twice at once (SC-006)", async () => {
    const { rep, person } = await newRep(company.orgId);
    const again = await connectClient("modern", { token: person.token });
    opened.push(again);
    await call(rep, "add_to_draft", { customer_id: 3, lines: [{ product_code: "P-4", quantity: 7 }] });
    const before = await orders();

    const results = await Promise.all([call(rep, "submit_draft"), call(again, "submit_draft")]);
    expect(results.filter((result) => !result.isError)).toHaveLength(1);
    expect(results.find((result) => result.isError)?.text).toMatch(
      /^(The draft is being sent right now\. Wait a moment, then check list_orders\.|The draft is empty: .+)$/,
    );
    expect((await orders()).count).toBe(before.count + 1);
  });

  it("refuses changes and a second send while the draft is being sent", async () => {
    const { rep, person } = await newRep(company.orgId);
    await call(rep, "add_to_draft", { customer_id: 1, lines: [{ product_code: "P-1", quantity: 2 }] });
    // A send under way: the object's own first step, as a submit_draft still saving would hold it.
    expect(await userState(person.identity).beginSend()).toMatchObject({ ok: true });

    for (const [tool, args] of [
      ["add_to_draft", { customer_id: 2 }],
      ["clear_draft", {}],
    ] as const) {
      const refused = await call(rep, tool, args);
      expect(refused.isError, tool).toBe(true);
      expect(refused.text, tool).toBe(BEING_SENT);
    }
    const busy = await call(rep, "submit_draft");
    expect(busy.isError).toBe(true);
    expect(busy.text).toBe("The draft is being sent right now. Wait a moment, then check list_orders.");
  });

  it("warns once about a send that didn't finish, then sends", async () => {
    const { rep, person } = await newRep(company.orgId);
    await call(rep, "add_to_draft", { customer_id: 1, lines: [{ product_code: "P-1", quantity: 2 }] });
    await userState(person.identity).beginSend();
    await interruptSend(person);

    const warned = await call(rep, "submit_draft");
    expect(warned.isError).toBe(true);
    expect(warned.text).toBe(INTERRUPTED);
    expect((await call(rep, "view_draft")).structured?.draft).toMatchObject({ customer: { customer_id: 1 } });
    const sent = await call(rep, "submit_draft");
    expect(sent.isError, sent.text).toBe(false);
  });

  it("doesn't send or show a draft whose 24 hours ran out before the alarm ran", async () => {
    // An alarm can run late, so the object checks the 24 hours itself (end-of-step review, round 2).
    const { rep, person } = await newRep(company.orgId);
    await call(rep, "add_to_draft", { customer_id: 1, lines: [{ product_code: "P-1", quantity: 2 }] });
    await runInDurableObject(userState(person.identity), (_instance, objectState) => {
      const kv = objectState.storage.kv;
      const draft = kv.get<{ updated_at: number }>("draft");
      if (draft === undefined) throw new Error("no draft");
      kv.put("draft", { ...draft, updated_at: draft.updated_at - 25 * 60 * 60 * 1000 });
    });
    const before = await orders();

    const sent = await call(rep, "submit_draft");
    expect(sent.isError).toBe(true);
    expect(sent.text).toBe("The draft is empty: it has no customer and no lines yet. Add them with add_to_draft, then send it.");
    expect(await orders()).toEqual(before);
    expect((await call(rep, "view_draft")).text).toBe("The draft is empty.");
  });

  it("rolls back a save that would commit after its deadline, and keeps the draft (research R10)", async () => {
    // The deadline keeps a slow save from committing after the send's mark has run out, when a
    // second send of the same draft may already have begun (end-of-step review, round 1).
    const person = await personIn(company.orgId);
    const ctx: TenantContext = {
      orgId: company.orgId,
      userId: person.identity.userId,
      role: person.identity.role,
      tier: route,
      requestId: crypto.randomUUID(),
      clientId: "test-client",
    };
    const state = userState(person.identity);
    const lines = [{ product_code: "P-1", quantity: 2 }];
    await state.addToDraft({ customer_id: 1, lines });
    const before = await orders();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const error = await saveOrder(ctx, { customer_id: 1, lines, order_date: todayUtc() }, Date.now() - 1).catch(
        (caught: unknown) => caught,
      );
      expect(error).toBeInstanceOf(DatabaseUnavailableError);
      const entries = logged.mock.calls.flatMap(([text]) => {
        try {
          return [JSON.parse(String(text)) as Record<string, unknown>];
        } catch {
          return [];
        }
      });
      expect(entries.find((entry) => entry.reason === "commit_deadline")).toEqual({
        org: company.orgId,
        request: ctx.requestId,
        event: "db_error",
        ref: (error as DatabaseUnavailableError).reference,
        kind: "timeout",
        reason: "commit_deadline",
      });
      expect(await orders()).toEqual(before);

      const result = await sendDraft(state, (draft) => saveOrder(ctx, { ...draft, order_date: todayUtc() }, Date.now() - 1), ctx);
      expect(result.content[0].text).toMatch(
        /^The order was not saved: the sales database isn't reachable right now\. Try again in a moment\. \(ref [0-9a-f-]{36}\) The draft is kept\.$/,
      );
      expect(await orders()).toEqual(before);
      expect(await state.getDraft()).toMatchObject({ customer_id: 1, lines });
      expect(await state.beginSend()).toMatchObject({ ok: true });
    } finally {
      logged.mockRestore();
    }
  });
});

describe("a send whose save fails (User Story 2, through sendDraft)", () => {
  const scope = { orgId: SHARED_ORG, requestId: "test-request" };

  /** A new person's object, holding a draft for customer 1 with five of P-1. */
  async function stateWithDraft() {
    const state = userState({ orgId: SHARED_ORG, userId: uniqueOrgId("person") });
    await state.addToDraft({ customer_id: 1, lines: [{ product_code: "P-1", quantity: 5 }] });
    return state;
  }

  const failingWith = (error: unknown) => async () => {
    throw error;
  };

  it.each([
    [
      "a customer or product isn't found",
      new NotFoundError({ customerId: 99, noCustomers: false, productCodes: [] }),
      `${customerNotFound(99)} The draft is kept.`,
    ],
    [
      "the database can't be reached",
      new DatabaseUnavailableError("ref-1", "connect"),
      "The order was not saved: the sales database isn't reachable right now. Try again in a moment. (ref ref-1) The draft is kept.",
    ],
    [
      "the company's setup is wrong",
      new TenantSetupError("ref-2"),
      "This company's data isn't set up correctly. Contact Stockroom support. (ref ref-2) The draft is kept.",
    ],
    [
      "the outcome is unknown",
      new OrderOutcomeUnknownError("ref-3", "dropped"),
      "The sales database stopped answering while the order was being saved, so it may or may not have been saved. " +
        "Check list_orders for this customer before trying again. (ref ref-3) " +
        "The draft is kept: check list_orders before sending it again.",
    ],
  ])("keeps the draft when %s, and releases it", async (_case, error, text) => {
    const state = await stateWithDraft();
    const result = await sendDraft(state, failingWith(error), scope);
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe(text);
    expect(await state.getDraft()).toMatchObject({ customer_id: 1, lines: [{ product_code: "P-1", quantity: 5 }] });
    expect(await state.beginSend()).toMatchObject({ ok: true });
  });

  it("keeps the draft after an unexpected error, and says to check list_orders", async () => {
    const state = await stateWithDraft();
    const result = await sendDraft(state, failingWith(new Error("something unexpected")), scope);
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(
      /^submit_draft failed because of a problem on the server\. \(ref [0-9a-f-]{36}\) The draft is kept: check list_orders before sending it again\.$/,
    );
    expect(await state.getDraft()).not.toBeNull();
  });

  it("still succeeds when the order is saved but the draft can't be cleared, and says so", async () => {
    const state = await stateWithDraft();
    const order = {
      order_id: 7,
      order_date: "2026-12-08",
      customer_id: 1,
      customer: "Ali Traders",
      city: "Karachi",
      currency: "PKR" as const,
      lines: [{ product_code: "P-1", product: "Green Tea", quantity: 5, unit_price: "500.00", line_total: "2500.00" }],
      total: "2500.00",
      created_at: "2026-12-08T10:00:00.000Z",
    };
    const finishFails = {
      beginSend: () => state.beginSend(),
      abortSend: (token: string) => state.abortSend(token),
      finishSend: async (): Promise<{ cleared: boolean }> => {
        throw new Error("the object couldn't be reached");
      },
    };
    const result = await sendDraft(finishFails, async () => order, scope);
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual(order);
    expect(result.content[0].text).toBe(
      'Order #7 saved for "Ali Traders", "Karachi", dated 2026-12-08 (PKR): 5 × P-1 "Green Tea" at 500.00 = 2,500.00. ' +
        "Total 2,500.00. The draft couldn't be cleared: clear it with clear_draft in a minute, so it isn't sent again.",
    );
  });

  it("says nothing was sent when the draft can't be reached, and never saves", async () => {
    let saved = false;
    const unreachable = {
      beginSend: async (): Promise<BeginResult> => {
        throw new Error("the object couldn't be reached");
      },
      finishSend: async () => ({ cleared: false }),
      abortSend: async () => ({ released: false, expired: false }),
    };
    const result = await sendDraft(
      unreachable,
      async () => {
        saved = true;
        throw new Error("never called");
      },
      scope,
    );
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(
      /^Your draft couldn't be reached just now, so nothing was sent\. Try again in a few seconds\. \(ref [0-9a-f-]{36}\)$/,
    );
    expect(saved).toBe(false);
  });

  it("keeps the draft when the save fails and the mark can't be released: busy until the mark runs out, then a warning", async () => {
    const state = await stateWithDraft();
    const abortFails = {
      beginSend: () => state.beginSend(),
      finishSend: (token: string) => state.finishSend(token),
      abortSend: async (): Promise<{ released: boolean; expired: boolean }> => {
        throw new Error("the object couldn't be reached");
      },
    };
    const result = await sendDraft(abortFails, failingWith(new DatabaseUnavailableError("ref-5", "connect")), scope);
    expect(result.content[0].text).toBe(
      "The order was not saved: the sales database isn't reachable right now. Try again in a moment. (ref ref-5) The draft is kept.",
    );
    expect(await state.beginSend()).toEqual({ ok: false, reason: "busy" });
    await markRunsOut(state);
    expect(await state.beginSend()).toEqual({ ok: false, reason: "interrupted" });
    expect(await state.getDraft()).toMatchObject({ customer_id: 1, lines: [{ product_code: "P-1", quantity: 5 }] });
  });

  it("clears a draft whose 24 hours ran out during a send that failed, and says so", async () => {
    const state = await stateWithDraft();
    // The 24 hours run out while the order is being saved: after the send began, before it fails.
    // (A draft already past its 24 hours can't be sent at all.)
    const expiresThenFails = async () => {
      await runInDurableObject(state, (_instance, objectState) => {
        const kv = objectState.storage.kv;
        const draft = kv.get<{ updated_at: number }>("draft");
        if (draft === undefined) throw new Error("no draft");
        kv.put("draft", { ...draft, updated_at: draft.updated_at - 25 * 60 * 60 * 1000 });
      });
      throw new DatabaseUnavailableError("ref-6", "connect");
    };
    const result = await sendDraft(state, expiresThenFails, scope);
    expect(result.content[0].text).toBe(
      "The order was not saved: the sales database isn't reachable right now. Try again in a moment. (ref ref-6) " +
        "The draft was last changed more than 24 hours ago, so it has now been cleared.",
    );
    expect(await state.getDraft()).toBeNull();
  });

  it("gives the save a time to commit by, before the send's mark runs out", async () => {
    const state = await stateWithDraft();
    let commitBy = 0;
    const started = Date.now();
    await sendDraft(state, async (_draft, by) => {
      commitBy = by;
      throw new DatabaseUnavailableError("ref-4", "timeout");
    }, scope);
    expect(commitBy).toBeGreaterThan(started);
    expect(commitBy - started).toBeLessThanOrEqual(SEND_TIMEOUT_MS - 15_000);
  });
});
