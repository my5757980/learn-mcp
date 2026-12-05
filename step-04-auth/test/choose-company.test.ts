import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { connectClient } from "./helpers/mcp-client";
import { call } from "./helpers/notes";
import {
  Browser,
  type Person,
  connect,
  formField,
  newPerson,
  redirectTarget,
  registerTestClient,
  startAuthorization,
} from "./helpers/oauth-flow";
import { addMembership, createCompany, removeMembership } from "./helpers/seed";

// Choosing a company when a person belongs to more than one (spec US2, scenario 4, and the edge
// cases; specs/step-04-auth/contracts/http-and-mcp.md, section 5).

const WRONG_ORIGIN = "This form must be sent from the Stockroom sign-in page.";
// As the page writes it: the apostrophes are HTML-escaped.
const NO_COMPANY = "Your account doesn&#39;t belong to any company, so it can&#39;t be connected.";
const NOT_YOUR_COMPANY = "Choose one of the companies listed here.";

/** Signs the person in from a fresh authorization and opens the company page it leads to. */
async function reachChooseCompany(person: Person) {
  const browser = new Browser();
  const authorization = await startAuthorization(browser, await registerTestClient());
  const signIn = await browser.get(redirectTarget(authorization.response));
  const oauthQuery = formField(await signIn.text(), "oauth_query");
  const answer = await browser.post("/sign-in", { email: person.email, password: person.password, oauth_query: oauthQuery });
  const target = redirectTarget(answer);
  expect(target.pathname).toBe("/choose-company");
  const page = await browser.get(target);
  return { browser, target, page, html: await page.text() };
}

/** How many companies the person belongs to, read with SQL. */
async function membershipCount(userId: string): Promise<number> {
  const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM member WHERE userId = ?1`).bind(userId).first<{ n: number }>();
  return row?.n ?? 0;
}

describe("a person in two companies", () => {
  it("is asked to choose, with both company names escaped", async () => {
    const person = newPerson("Zara Malik");
    const own = await connect({ person, mode: "sign-up" });
    const second = await createCompany("<b>Rawal & Sons</b>");
    await addMembership(own.userId, second, "member");

    const { page, html } = await reachChooseCompany(person);
    expect(page.status).toBe(200);
    expect(html).toContain("Zara Malik&#39;s company");
    expect(html).toContain("&lt;b&gt;Rawal &amp; Sons&lt;/b&gt;");
    expect(html).not.toContain("<b>");
    expect(html).toContain(`value="${own.orgId}"`);
    expect(html).toContain(`value="${second}"`);
  });

  it("gets a token for the company chosen each time, and separate notes in each", async () => {
    const person = newPerson("Omar Farooq");
    const own = await connect({ person, mode: "sign-up" });
    const shared = await createCompany("Islamabad Imports");
    await addMembership(own.userId, shared, "member");

    const inOwn = await connect({ person, mode: "sign-in", chooseOrgId: own.orgId });
    expect(inOwn.orgId).toBe(own.orgId);
    const inShared = await connect({ person, mode: "sign-in", chooseOrgId: shared });
    expect(inShared.orgId).toBe(shared);

    const ownClient = await connectClient("modern", { token: inOwn.accessToken });
    const sharedClient = await connectClient("modern", { token: inShared.accessToken });
    try {
      expect((await call(ownClient, "create_note", { account: "Own Co", text: "Only in my own company" })).isError).toBe(false);
      expect((await call(sharedClient, "create_note", { account: "Shared Co", text: "Only in Islamabad Imports" })).isError).toBe(false);
      const accounts = async (client: typeof ownClient) =>
        ((await call(client, "list_notes")).structured as { notes: { account: string }[] }).notes.map((note) => note.account);
      expect(await accounts(ownClient)).toEqual(["Own Co"]);
      expect(await accounts(sharedClient)).toEqual(["Shared Co"]);
    } finally {
      await ownClient.close();
      await sharedClient.close();
    }
  });

  it("refuses a company the person doesn't belong to with 400, and goes no further", async () => {
    const person = newPerson("Hina Shah");
    const own = await connect({ person, mode: "sign-up" });
    await addMembership(own.userId, await createCompany("Second Co"), "member");
    const stranger = await createCompany("Not Yours Co");

    const { browser, html } = await reachChooseCompany(person);
    const answer = await browser.post("/choose-company", { organizationId: stranger, oauth_query: formField(html, "oauth_query") });
    expect(answer.status).toBe(400);
    expect(answer.headers.get("Location")).toBeNull();
    const page = await answer.text();
    expect(page).toContain(NOT_YOUR_COMPANY);
    expect(page).not.toContain("Not Yours Co");
  });
});

describe("the company page's form", () => {
  it("refuses a POST from another site, or with no Origin, with 403", async () => {
    for (const origin of ["https://evil.example", null]) {
      const answer = await new Browser().post("/choose-company", { organizationId: "x", oauth_query: "x" }, origin);
      expect(answer.status).toBe(403);
      expect(await answer.text()).toContain(WRONG_ORIGIN);
    }
  });
});

describe("a person who belongs to no company", () => {
  it("sees the no-company message, no form, and gets no token", async () => {
    const person = newPerson("Left Everything");
    const own = await connect({ person, mode: "sign-up" });
    // Removed from their personal company, which still exists, so sign-in doesn't repair it.
    await removeMembership(own.userId, own.orgId);

    const { browser, target, page, html } = await reachChooseCompany(person);
    expect(page.status).toBe(403);
    expect(html).toContain(NO_COMPANY);
    expect(html).not.toContain("<form");
    expect(await membershipCount(own.userId)).toBe(0);

    // Posting the old company anyway, with the page's own signed query, gets nowhere either.
    const sneaky = await browser.post("/choose-company", { organizationId: own.orgId, oauth_query: target.search.slice(1) });
    expect(sneaky.status).toBe(403);
    expect(sneaky.headers.get("Location")).toBeNull();
    expect(await sneaky.text()).toContain(NO_COMPANY);
  });
});
