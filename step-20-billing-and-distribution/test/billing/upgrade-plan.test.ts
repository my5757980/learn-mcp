import { createExecutionContext } from "cloudflare:test";
import { env, withEnv } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { plansAddress } from "../../src/billing/links";
import { fitsClaim } from "../../src/billing/upgrade-link";
import worker from "../../src/index";
import { OPEN_INPUT } from "../../src/security/confirm";
import { callOnce, connectClient } from "../helpers/mcp-client";
import { Browser, connect, newPerson, redirectTarget } from "../helpers/oauth-flow";
import { uniqueOrgId } from "../helpers/pg";
import { putOnPlan } from "../helpers/plans";
import type { TestPerson } from "../helpers/seed";
import { checkoutPage, checkoutRows, deliverEvent, installStripeFake, paidEvent, planRow, stripeId } from "../helpers/stripe";
import { type RpcAnswer, type TasksClient, tasksClient } from "../helpers/tasks-client";
import { personIn } from "../helpers/tenancy";

// Step 20: upgrade_plan (src/tools/upgrade-plan.ts; specs/step-20-billing-and-distribution/spec.md,
// FR-014 and FR-015, and the billing test BT-1). Most of it goes through the raw client, which can say that
// it opens links (URL-mode elicitation) and answer the question as a person would. Stripe is the fake of
// test/helpers/stripe.ts, and the tool itself must never ask it for anything.

/** What a client that shows forms and opens links declares. */
const OPENS_LINKS = { capabilities: { elicitation: { form: {}, url: {} } } };

let stripe: ReturnType<typeof installStripeFake>;
beforeEach(() => {
  stripe = installStripeFake();
});
afterEach(() => stripe.restore());

/** A new company on the free plan, one of its admins, and a raw client for them. */
async function newAdmin() {
  const admin = await personIn(uniqueOrgId("upgrade"), "admin");
  return { admin, orgId: admin.identity.orgId, client: await tasksClient({ token: admin.token }) };
}

const ask = (client: TasksClient, plan: string, options = OPENS_LINKS) => client.callTool("upgrade_plan", { plan }, options);

/** The same call again, with the person's answer and the sealed state, as a client sends it. */
function answer(client: TasksClient, plan: string, action: string, requestState: unknown): Promise<RpcAnswer> {
  return client.request(
    "tools/call",
    { name: "upgrade_plan", arguments: { plan }, inputResponses: { [OPEN_INPUT]: { action } }, ...(requestState === undefined ? {} : { requestState }) },
    OPENS_LINKS,
  );
}

const textOf = ({ result }: RpcAnswer) => ((result?.content as { text?: string }[] | undefined) ?? []).map((block) => block.text ?? "").join("\n");
const structuredOf = ({ result }: RpcAnswer) => result?.structuredContent as Record<string, unknown> | undefined;

/** The one question in the answer: the page to open. */
function questionOf(asked: RpcAnswer): { mode: string; message: string; url: string } {
  expect(asked.result, asked.raw).toMatchObject({ resultType: "input_required", requestState: expect.any(String) });
  const requests = asked.result?.inputRequests as Record<string, { method: string; params: { mode: string; message: string; url: string } }>;
  expect(Object.keys(requests)).toEqual([OPEN_INPUT]);
  expect(requests[OPEN_INPUT].method).toBe("elicitation/create");
  return requests[OPEN_INPUT].params;
}

describe("upgrade_plan, for a client that opens links", () => {
  it("asks the person to open a page outside the chat, with the price, and never asks for a card", async () => {
    const { admin, orgId, client } = await newAdmin();
    const asked = await ask(client, "pro");
    const { mode, message, url } = questionOf(asked);
    expect(mode).toBe("url");
    expect(message).toBe(
      "Move your company to the Pro plan: $29 a month, 5,000 credits a month. This opens Stripe's payment page in your browser, " +
        "after you sign in to Stockroom there. Your card details stay on Stripe's page. If this question closes before you have " +
        "paid, finish paying all the same: the plan changes once Stripe confirms it.",
    );
    // Not a form, so there is nowhere to type anything.
    expect(asked.raw).not.toContain("requestedSchema");

    // The address is our own page, for this person, company and plan only, and it names none of them.
    const link = new URL(url);
    expect(`${link.origin}${link.pathname}`).toBe(plansAddress(env));
    const claim = { orgId, userId: admin.identity.userId, planId: "pro" as const, expires: Number(link.searchParams.get("expires")) };
    expect(await fitsClaim(env, claim, link.searchParams.get("sig") ?? "")).toBe(true);
    expect(url).not.toContain(orgId);
    expect(url).not.toContain(admin.identity.userId);

    expect(stripe.asked).toEqual([]);
    expect(await planRow(orgId)).toBeUndefined();
  });

  it("says that nothing has changed when the person opened the page: only Stripe's event changes the plan", async () => {
    const { orgId, client } = await newAdmin();
    const asked = await ask(client, "pro");
    const opened = await answer(client, "pro", "accept", asked.result?.requestState);
    // An error, and never the same question again, so the client can say what is missing.
    expect(opened.result, opened.raw).toMatchObject({ isError: true });
    expect(textOf(opened)).toMatch(/^Nothing has changed yet: Stripe hasn't confirmed a payment\. Once the person has paid/);
    expect(await planRow(orgId)).toBeUndefined();
  });

  it("starts nothing when the person says no", async () => {
    const { client } = await newAdmin();
    const asked = await ask(client, "pro");
    const refused = await answer(client, "pro", "decline", asked.result?.requestState);
    expect(refused.result?.isError).toBe(true);
    expect(textOf(refused)).toBe("Not done: the person chose not to open the payment page, so nothing was started.");
  });

  it("says only what it knows when the question closes unanswered, because the page may still be open", async () => {
    const { orgId, client } = await newAdmin();
    const asked = await ask(client, "pro");
    const closed = await answer(client, "pro", "cancel", asked.result?.requestState);
    expect(closed.result?.isError).toBe(true);
    expect(textOf(closed)).toMatch(/^Nothing has changed yet: the question wasn't answered\. Once the person has paid/);
    expect(textOf(closed)).not.toContain("charged");

    // They had opened it, and paid: the same late answer now finds the plan.
    await putOnPlan(orgId, "pro");
    const late = await answer(client, "pro", "cancel", asked.result?.requestState);
    expect(structuredOf(late)).toEqual({ state: "already_on_plan", current_plan: "pro", link: null });
    expect(textOf(late)).toMatch(/^The upgrade has gone through\. /);
  });

  it("refuses an answer that was given to another question: another plan, person or company, or none at all", async () => {
    const { orgId, client } = await newAdmin();
    const state = (await ask(client, "pro")).result?.requestState as string;
    const colleague = await tasksClient({ token: (await personIn(orgId, "admin")).token });
    const stranger = (await newAdmin()).client;

    const moved = "was made for a different call: other arguments, another person or another company";
    for (const [who, plan, sealed, why] of [
      [client, "team", state, moved],
      [colleague, "pro", state, moved],
      [stranger, "pro", state, moved],
      [client, "pro", `${state.slice(0, -2)}xx`, "has been changed"],
      [client, "pro", undefined, "is missing"],
    ] as const) {
      const refused = await answer(who, plan, "accept", sealed);
      expect(refused.result?.isError, why).toBe(true);
      expect(textOf(refused)).toBe(`The answer ${why}. Nothing was changed. Call upgrade_plan again to start over.`);
    }
  });
});

describe("upgrade_plan, for a client that can't open links", () => {
  it.each([
    ["shows forms only", { elicitation: { form: {} } }],
    ["says elicitation without a mode, which means forms", { elicitation: {} }],
    ["has no elicitation", {}],
  ])("gives the same link as text, when the client %s", async (_what, capabilities) => {
    const { admin, orgId, client } = await newAdmin();
    const given = await client.callTool("upgrade_plan", { plan: "team" }, { capabilities });
    expect(given.error, given.raw).toBeUndefined();
    const { state, current_plan, link } = structuredOf(given) as { state: string; current_plan: string; link: string };
    expect({ state, current_plan }).toEqual({ state: "open_link", current_plan: "free" });

    const url = new URL(link);
    const claim = { orgId, userId: admin.identity.userId, planId: "team" as const, expires: Number(url.searchParams.get("expires")) };
    expect(await fitsClaim(env, claim, url.searchParams.get("sig") ?? "")).toBe(true);
    // On a line of its own, so nothing after it can end up in the address.
    expect(textOf(given).split("\n")).toContain(link);
    expect(textOf(given)).toContain("Nothing has changed yet.");
    // There is no question here that could close.
    expect(textOf(given)).not.toContain("question");
  });

  it("does the same for a 2025-era client", async () => {
    const { admin } = await newAdmin();
    const client = await connectClient("legacy", { token: admin.token });
    try {
      const given = await callOnce(client, "upgrade_plan", { plan: "pro" });
      expect(given.structured).toMatchObject({ state: "open_link", current_plan: "free", link: expect.stringContaining(plansAddress(env)) });
    } finally {
      await client.close();
    }
  });
});

describe("who and when", () => {
  it("a member who isn't an owner or admin tries to upgrade the company and is refused, without a link (BT-1)", async () => {
    const orgId = uniqueOrgId("upgrade");
    const member: TestPerson = await personIn(orgId, "member");
    const refused = await ask(await tasksClient({ token: member.token }), "pro");
    expect(refused.result?.isError).toBe(true);
    expect(textOf(refused)).toBe("Only company admins can change the company's plan. Your role in this company is member.");
    expect(refused.raw).not.toContain("http");
    expect(stripe.asked).toEqual([]);
    expect(await checkoutRows(orgId)).toEqual([]);
  });

  it("tells a company that has the plan, or a bigger one, instead of selling it again", async () => {
    const { orgId, client } = await newAdmin();
    await putOnPlan(orgId, "pro");
    const same = await ask(client, "pro");
    expect(structuredOf(same)).toEqual({ state: "already_on_plan", current_plan: "pro", link: null });
    expect(textOf(same)).toBe("Your company is on the Pro plan: 5,000 credits a month.");

    await putOnPlan(orgId, "team");
    const smaller = await ask(client, "pro");
    expect(structuredOf(smaller)).toMatchObject({ state: "already_on_plan", current_plan: "team" });
    expect(textOf(smaller)).toContain("That is bigger than Pro. To move to a smaller plan or cancel, open the plans page, outside this chat:");
  });

  it("refuses a plan that isn't sold", async () => {
    const { client } = await newAdmin();
    for (const plan of ["free", "enterprise", ""]) {
      const refused = await ask(client, plan);
      expect(refused.result?.isError ?? refused.error !== undefined, plan).toBe(true);
    }
  });

  it("starts nothing while Stripe isn't set up, and says so", async () => {
    const { admin } = await newAdmin();
    const unready: Env = { ...env, STRIPE_SECRET_KEY: "change-me" };
    const client = await tasksClient({
      token: admin.token,
      send: (request) =>
        withEnv(unready, () =>
          worker.fetch(new Request<unknown, IncomingRequestCfProperties>(request), unready, createExecutionContext()),
        ) as Promise<Response>,
    });
    const refused = await ask(client, "pro");
    expect(refused.result?.isError).toBe(true);
    expect(textOf(refused)).toBe("Payments aren't set up on this server yet, so the plan can't be changed here. Nothing was started.");
  });
});

describe("an upgrade from the chat, from start to end", () => {
  it("goes from the question to the person's own browser, to Stripe, and back through Stripe's signed event", async () => {
    // A real person, who connected the app and is still signed in to Stockroom in their browser.
    const browser = new Browser();
    const { accessToken, userId, orgId } = await connect({ person: newPerson("Amna Admin"), mode: "sign-up", browser });
    const client = await tasksClient({ token: accessToken });

    // 1. In the chat: the question, with the link.
    const asked = await ask(client, "pro");
    const { url } = questionOf(asked);

    // 2. In the browser: our page checks who opened it, and goes on to Stripe's.
    const target = redirectTarget(await browser.get(url));
    const [session] = await checkoutRows(orgId);
    expect(session).toMatchObject({ plan_id: "pro", created_by: userId, state: "open" });
    expect(target.toString()).toBe(checkoutPage(session.session_id));

    // 3. Back in the chat before the payment: nothing has changed.
    const early = await answer(client, "pro", "accept", asked.result?.requestState);
    expect(early.result?.isError).toBe(true);
    expect(textOf(early)).toContain("Stripe hasn't confirmed a payment");

    // 4. The person pays on Stripe's page, and Stripe tells the webhook.
    const ids = { session: session.session_id, subscription: stripeId("sub"), customer: stripeId("cus") };
    expect((await deliverEvent(paidEvent(ids))).status).toBe(200);

    // 5. In the chat: the plan has changed, whichever tool is asked.
    const paid = await answer(client, "pro", "accept", asked.result?.requestState);
    expect(structuredOf(paid)).toMatchObject({ state: "already_on_plan", current_plan: "pro" });
    expect(textOf(paid)).toBe("The upgrade has gone through. Your company is now on the Pro plan: 5,000 credits a month.");
    const shown = await client.callTool("get_my_plan");
    expect(structuredOf(shown)).toMatchObject({ plan: { id: "pro" }, credits: { used: 0, limit: 5000 } });
  });
});
