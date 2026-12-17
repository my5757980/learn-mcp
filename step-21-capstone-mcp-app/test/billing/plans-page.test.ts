import { env } from "cloudflare:workers";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { WRONG_CREDENTIALS } from "../../src/auth/page-routes";
import { plansAddress } from "../../src/billing/links";
import { LINK_EXPIRED, LINK_NOT_YOURS, THANK_YOU, WRONG_PAGE } from "../../src/billing/plans-routes";
import type { PaidPlanId } from "../../src/billing/store";
import { LINK_MINUTES, upgradeLink } from "../../src/billing/upgrade-link";
import { companyUsage } from "../../src/billing/usage-client";
import { type LogWatch, watchLogs } from "../helpers/events";
import { Browser, type Person, connect, formField, newPerson, redirectTarget } from "../helpers/oauth-flow";
import { putOnPlan } from "../helpers/plans";
import { addMembership, createCompany, setRole } from "../helpers/seed";
import { PORTAL_PAGE, checkoutPage, checkoutRows, deliverEvent, installStripeFake, paidEvent, planRow, stripeId } from "../helpers/stripe";

// Step 20: the plans page in a browser (src/billing/plans-routes.ts, src/billing/plans-page.ts;
// specs/step-20-billing-and-distribution/spec.md, FR-008, FR-013 and FR-014, and the billing test BT-1).
// The people sign up and sign in for real, on the server's own pages, and every request goes to the
// Worker. Stripe is the fake of test/helpers/stripe.ts.

const PLANS = plansAddress(env);

/** Someone who signed up: their browser, still signed in, and the company of their own they are an admin of. */
interface Visitor {
  person: Person;
  browser: Browser;
  userId: string;
  ownOrgId: string;
}

async function signUp(name: string): Promise<Visitor> {
  const browser = new Browser();
  const person = newPerson(name);
  const { userId, orgId } = await connect({ person, mode: "sign-up", browser });
  return { person, browser, userId, ownOrgId: orgId };
}

let stripe: ReturnType<typeof installStripeFake>;
let logs: LogWatch;
/** An admin and a member, whom each test puts in a company of its own. */
let admin: Visitor;
let member: Visitor;
/** The test's company: the admin and the member are in it, and it never paid. */
let orgId: string;

beforeAll(async () => {
  admin = await signUp("Amna Admin");
  member = await signUp("Mansoor Member");
});

beforeEach(async () => {
  stripe = installStripeFake();
  logs = watchLogs();
  orgId = await createCompany("Al-Noor Traders");
  await addMembership(admin.userId, orgId, "admin");
  await addMembership(member.userId, orgId, "member");
});
afterEach(async () => {
  stripe.restore();
  logs.restore();
  // Each test begins with two companies on the admin's page: their own, and the test's.
  for (const { userId, ownOrgId } of [admin, member]) {
    await env.DB.prepare("DELETE FROM member WHERE userId = ?1 AND organizationId <> ?2").bind(userId, ownOrgId).run();
  }
});

const signedIn = (visitor: Visitor) => visitor.browser;
const checkout = (visitor: Visitor, plan: string, organizationId = orgId, origin?: string | null) =>
  signedIn(visitor).post("/plans/checkout", { organizationId, plan }, origin);

/** The part of the page about one company: from its heading to the next one, or to the page's end. */
function sectionOf(html: string, companyName: string): string {
  const [, rest] = html.split(`<h2>${companyName}</h2>`);
  if (rest === undefined) throw new Error(`The page has no company ${companyName}.`);
  return rest.split(/<h2>|<p class="muted">Payments run/)[0];
}

describe("what the page shows", () => {
  it("asks a visitor with no session to sign in, and says nothing about any company or price", async () => {
    const page = await new Browser().get(PLANS);
    const html = await page.text();
    expect(page.status).toBe(200);
    expect(html).toContain("Sign in to see your company's plan");
    expect(html).not.toContain("Al-Noor");
    expect(html).not.toContain("$");
    expect(page.headers.get("Cache-Control")).toContain("no-store");
    expect(page.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
  });

  it("shows each of the person's companies, its plan and its month, with buttons only for an admin", async () => {
    await companyUsage({ orgId, userId: "anyone" }).spend(52, 100);
    const own = await (await signedIn(admin).get(PLANS)).text();
    const section = sectionOf(own, "Al-Noor Traders");
    expect(section).toContain("<strong>Free plan</strong>");
    expect(section).toContain("52 of 100 credits used");
    expect(section).toContain("48 left.");
    expect(section).toContain("Upgrade to Pro: $29 a month, 5,000 credits");
    expect(section).toContain("Upgrade to Team: $99 a month, 25,000 credits");
    // Their own company is on the same page, with its own month.
    expect(own.match(/<h2>/g)).toHaveLength(2);

    const seen = sectionOf(await (await signedIn(member).get(PLANS)).text(), "Al-Noor Traders");
    expect(seen).toContain("52 of 100 credits used");
    expect(seen).toContain("Only an admin of the company can change its plan.");
    expect(seen).not.toContain("<button");
  });

  it("shows a company's name as text, whatever it is", async () => {
    const odd = await createCompany('<img src=x onerror="alert(1)"> & Sons');
    await addMembership(admin.userId, odd, "admin");
    const html = await (await signedIn(admin).get(PLANS)).text();
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; Sons");
  });

  it("thanks a person who comes back from Stripe, and shows the plan that Stripe's event set, never the address", async () => {
    const before = await (await signedIn(admin).get(`${PLANS}?paid=1`)).text();
    expect(before).toContain(THANK_YOU);
    expect(sectionOf(before, "Al-Noor Traders")).toContain("<strong>Free plan</strong>");

    await putOnPlan(orgId, "pro");
    const after = sectionOf(await (await signedIn(admin).get(PLANS)).text(), "Al-Noor Traders");
    expect(after).toContain("<strong>Pro plan</strong>");
    expect(after).not.toContain("Upgrade to Pro");
    expect(after).toContain("Upgrade to Team");
    expect(after).toContain("Change the card, change the plan or cancel");
  });
});

describe("signing in on the page", () => {
  it("signs a person in and out again, and gives one message for a wrong password or an unknown address", async () => {
    const browser = new Browser();
    for (const form of [
      { email: admin.person.email, password: "not-the-password" },
      { email: "nobody@stockroom.test", password: "not-the-password" },
    ]) {
      const refused = await browser.post("/plans/sign-in", { ...form, link: "" });
      expect(refused.status).toBe(400);
      expect(await refused.text()).toContain(WRONG_CREDENTIALS);
    }
    const { email, password } = admin.person;
    expect(redirectTarget(await browser.post("/plans/sign-in", { email, password, link: "" })).toString()).toBe(PLANS);
    expect(await (await browser.get(PLANS)).text()).toContain(email);

    expect(redirectTarget(await browser.post("/plans/sign-out", {})).toString()).toBe(PLANS);
    expect(await (await browser.get(PLANS)).text()).toContain("Sign in to see");
  });

  it("sends nobody to another site: only a link of ours is carried through the sign-in", async () => {
    const { email, password } = admin.person;
    for (const link of ["https://example.com", "//example.com", "plan=pro&next=https://example.com"]) {
      const answer = await new Browser().post("/plans/sign-in", { email, password, link });
      expect(redirectTarget(answer).toString(), link).toBe(PLANS);
    }
  });
});

describe("paying from the page", () => {
  it("sends an admin to Stripe's page for the plan they chose, and records the session", async () => {
    const answer = await checkout(admin, "team");
    const [row] = await checkoutRows(orgId);
    expect(row).toMatchObject({ plan_id: "team", state: "open", created_by: admin.userId });
    expect(redirectTarget(answer).toString()).toBe(checkoutPage(row.session_id));
  });

  it("a member who isn't an owner or admin tries to upgrade the company and is refused, whatever they send (BT-1)", async () => {
    const answer = await checkout(member, "pro");
    expect(answer.status).toBe(403);
    expect(await answer.text()).toContain("Only an admin of the company can change its plan. Nothing was started.");
    expect((await signedIn(member).post("/plans/manage", { organizationId: orgId })).status).toBe(403);
    expect(stripe.asked).toEqual([]);
    expect(await checkoutRows(orgId)).toEqual([]);
    expect(await planRow(orgId)).toBeUndefined();
  });

  it("does nothing for a company the person isn't in, or a plan that isn't sold", async () => {
    for (const [plan, organizationId] of [
      ["pro", member.ownOrgId],
      ["pro", "fixture-a"],
      ["pro", ""],
      ["free", orgId],
      ["enterprise", orgId],
    ]) {
      expect(redirectTarget(await checkout(admin, plan, organizationId)).toString(), `${plan} ${organizationId}`).toBe(PLANS);
    }
    expect(stripe.asked).toEqual([]);
  });

  it("takes a form only from the page itself, and only with a session", async () => {
    for (const origin of ["https://example.com", "null", null]) {
      const answer = await checkout(admin, "pro", orgId, origin);
      expect(answer.status, String(origin)).toBe(403);
      expect(await answer.text()).toContain(WRONG_PAGE);
    }
    expect((await new Browser().post("/plans/checkout", { organizationId: orgId, plan: "pro" })).status).toBe(401);
    expect((await new Browser().post("/plans/manage", { organizationId: orgId })).status).toBe(401);
    expect(stripe.asked).toEqual([]);
  });

  it("opens Stripe's portal for an admin of a company that has paid, and explains why not for one that hasn't", async () => {
    const refused = await signedIn(admin).post("/plans/manage", { organizationId: orgId });
    expect(refused.status).toBe(409);
    expect(await refused.text()).toContain("This company has no subscription yet");
    await putOnPlan(orgId, "pro");
    expect(redirectTarget(await signedIn(admin).post("/plans/manage", { organizationId: orgId })).toString()).toBe(PORTAL_PAGE);
  });

  it("says that nothing was charged when Stripe can't be reached or isn't set up, and logs only the kind of error", async () => {
    stripe.down = true;
    const unreachable = await checkout(admin, "pro");
    expect(unreachable.status).toBe(502);
    expect(await unreachable.text()).toContain("Nothing was charged and nothing was changed.");

    stripe.down = false;
    stripe.prices.length = 0;
    const unset = await checkout(admin, "pro");
    expect(unset.status).toBe(503);
    // The page escapes the apostrophe.
    expect(await unset.text()).toContain("Payments aren&#39;t set up on this server yet, so nothing was started.");

    expect(logs.lines().filter((line) => line.event === "checkout.failed")).toEqual([
      { org: orgId, request: expect.any(String), event: "checkout.failed", error: "StripeConnectionError" },
      { org: orgId, request: expect.any(String), event: "checkout.failed", error: "StripeSetupError" },
    ]);
    expect(await checkoutRows(orgId)).toEqual([]);
  });
});

describe("a link from the chat", () => {
  const linkFor = (visitor: Visitor, planId: PaidPlanId = "pro", now?: number) =>
    upgradeLink(env, PLANS, { orgId, userId: visitor.userId, planId }, now);

  it("takes the admin it was made for straight to Stripe's page, and says nothing about them in its address", async () => {
    const link = new URL(await linkFor(admin));
    expect([...link.searchParams.keys()]).toEqual(["plan", "expires", "sig"]);
    expect(link.toString()).not.toContain(admin.userId);
    expect(link.toString()).not.toContain(orgId);

    const target = redirectTarget(await signedIn(admin).get(link));
    const [row] = await checkoutRows(orgId);
    expect(row).toMatchObject({ plan_id: "pro", created_by: admin.userId });
    expect(target.toString()).toBe(checkoutPage(row.session_id));
  });

  it("asks a signed-out person to sign in first, then goes on", async () => {
    const browser = new Browser();
    const link = await linkFor(admin, "team");
    const page = await browser.get(link);
    const html = await page.text();
    expect(html).toContain("Sign in to see");
    expect(stripe.asked).toEqual([]);

    const { email, password } = admin.person;
    const back = redirectTarget(await browser.post("/plans/sign-in", { email, password, link: formField(html, "link") }));
    expect(back.toString()).toBe(link);
    const target = redirectTarget(await browser.get(back));
    const [row] = await checkoutRows(orgId);
    expect(row.plan_id).toBe("team");
    expect(target.toString()).toBe(checkoutPage(row.session_id));
  });

  it("opens nothing for anyone else: another admin of the company, a member, or someone outside it", async () => {
    const link = await linkFor(admin);
    const colleague = await signUp("Bilal Colleague");
    await addMembership(colleague.userId, orgId, "admin");
    for (const visitor of [colleague, member]) {
      const answer = await signedIn(visitor).get(link);
      expect(answer.status).toBe(403);
      expect(await answer.text()).toContain(LINK_NOT_YOURS);
    }
    expect(stripe.asked).toEqual([]);
  });

  it("opens nothing once any part of it is changed", async () => {
    const link = new URL(await linkFor(admin));
    const changed = (name: string, value: string) => {
      const copy = new URL(link);
      copy.searchParams.set(name, value);
      return copy;
    };
    const signature = link.searchParams.get("sig") ?? "";
    const flipped = `${signature[0] === "0" ? "1" : "0"}${signature.slice(1)}`;
    const later = String(Number(link.searchParams.get("expires")) + 3600);
    for (const other of [changed("plan", "team"), changed("expires", later), changed("sig", flipped)]) {
      expect((await signedIn(admin).get(other)).status, other.search).toBe(403);
    }
    // Not a link at all: the plain page.
    for (const other of [changed("sig", "abc"), changed("plan", "gold"), changed("expires", "soon")]) {
      expect((await signedIn(admin).get(other)).status, other.search).toBe(200);
    }
    expect(stripe.asked).toEqual([]);
  });

  it("stops working after half an hour", async () => {
    const answer = await signedIn(admin).get(await linkFor(admin, "pro", Date.now() - (LINK_MINUTES + 1) * 60_000));
    expect(answer.status).toBe(410);
    expect(await answer.text()).toContain(LINK_EXPIRED);
    expect(stripe.asked).toEqual([]);
  });

  it("opens nothing for an admin who was demoted after asking for it", async () => {
    const link = await linkFor(admin);
    await setRole(admin.userId, orgId, "member");
    const answer = await signedIn(admin).get(link);
    expect(answer.status).toBe(403);
    expect(await answer.text()).toContain("Only an admin of the company can change its plan.");
    expect(stripe.asked).toEqual([]);
  });
});

describe("a payment from start to end", () => {
  it("changes the company's plan only when Stripe's event arrives, and the page shows it then", async () => {
    await checkout(admin, "pro");
    const [{ session_id: session }] = await checkoutRows(orgId);
    stripe.sessions.set(session, "complete");
    const back = await (await signedIn(admin).get(`${PLANS}?paid=1`)).text();
    expect(sectionOf(back, "Al-Noor Traders")).toContain("<strong>Free plan</strong>");
    // Pressing the button again meanwhile doesn't start a second payment.
    expect((await checkout(admin, "pro")).status).toBe(409);

    expect((await deliverEvent(paidEvent({ session, subscription: stripeId("sub"), customer: stripeId("cus") }))).status).toBe(200);
    const page = await (await signedIn(member).get(PLANS)).text();
    expect(sectionOf(page, "Al-Noor Traders")).toContain("<strong>Pro plan</strong>");
  });
});
