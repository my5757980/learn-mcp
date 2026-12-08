import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { call, connectClient } from "./helpers/mcp-client";
import { Browser, ORIGIN, type Person, formField, newPerson, redirectTarget } from "./helpers/oauth-flow";
import { uniqueOrgId } from "./helpers/pg";
import { createCompany, seedPerson, setRole } from "./helpers/seed";

// The page where an invited person accepts (specs/step-07-multi-tenancy/contracts/pages.md; FR-030,
// FR-031, SC-006). Invitations are made with invite_member, as an admin would, and the page is used
// as a browser would use it: a cookie jar, page loads and form posts.

const PAGE = "/accept-invitation";
const NOT_VALID = "This invitation link isn't valid.";
const REFUSED =
  "This invitation can't be used by the account you're signed in with. Ask the company's admin for a new link.";
const WRONG_ORIGIN = "This form must be sent from the Stockroom sign-in page.";
const WRONG_CREDENTIALS = "The email address or password is wrong.";

/** A company made for one test, with one admin who can invite. */
interface Company {
  orgId: string;
  name: string;
  adminId: string;
  adminToken: string;
}

async function companyWithAdmin(name: string): Promise<Company> {
  const orgId = await createCompany(name);
  const admin = await seedPerson({ userId: uniqueOrgId("page_admin"), orgId, role: "admin" });
  return { orgId, name, adminId: admin.identity.userId, adminToken: admin.token };
}

/** Invites `email` with invite_member, as the company's admin, and returns the ID in the link. */
async function invite(company: Company, email: string, role?: "admin"): Promise<string> {
  const client = await connectClient("modern", { token: company.adminToken });
  try {
    const result = await call(client, "invite_member", role === undefined ? { email } : { email, role });
    expect(result.isError, result.text).toBe(false);
    const link = new URL((result.structured as { link: string }).link);
    expect(link.pathname).toBe(PAGE);
    return link.searchParams.get("id") ?? "";
  } finally {
    await client.close();
  }
}

/** The page's address for one invitation. */
function pageOf(id: string): string {
  return `${PAGE}?id=${encodeURIComponent(id)}`;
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

/** Creates the person's account with the page's sign-up form, which sends the browser back to the page. */
async function signUpOnPage(browser: Browser, id: string, person: Person): Promise<void> {
  const answer = await browser.post(PAGE, {
    action: "sign-up",
    id,
    name: person.name,
    email: person.email,
    password: person.password,
  });
  expect(answer.status).toBe(302);
  expect(redirectTarget(answer).href).toBe(new URL(pageOf(id), ORIGIN).href);
}

/** The person's role in the company, from D1, or null when they aren't a member. */
async function roleOf(email: string, orgId: string): Promise<string | null> {
  const row = await env.DB.prepare(
    `SELECT m.role AS role FROM member m JOIN "user" u ON u.id = m.userId WHERE u.email = ?1 AND m.organizationId = ?2`,
  )
    .bind(email, orgId)
    .first<{ role: string }>();
  return row?.role ?? null;
}

/** The invitation's status in D1. */
async function statusOf(id: string): Promise<string | null> {
  const row = await env.DB.prepare(`SELECT status FROM invitation WHERE id = ?1`).bind(id).first<{ status: string }>();
  return row?.status ?? null;
}

/** Viewing and accepting both get the one 403 message, which names no company. */
async function expectRefused(browser: Browser, id: string, company: Company): Promise<void> {
  for (const answer of [await browser.get(pageOf(id)), await browser.post(PAGE, { action: "accept", id })]) {
    expect(answer.status).toBe(403);
    const text = textOf(await answer.text());
    expect(text).toContain(REFUSED);
    expect(text).not.toContain(company.name);
  }
}

describe("GET /accept-invitation", () => {
  it("refuses a missing or malformed id with 400", async () => {
    const browser = new Browser();
    for (const target of [PAGE, `${PAGE}?id=`, `${PAGE}?id=a%20b`, `${PAGE}?id=${"x".repeat(65)}`, `${PAGE}?id=..%2Fadmin`]) {
      const page = await browser.get(target);
      expect(page.status, target).toBe(400);
      expect(textOf(await page.text()), target).toContain(NOT_VALID);
    }
  });

  it("shows a visitor with no session the sign-in and sign-up forms, both keeping the id, and names no company", async () => {
    const company = await companyWithAdmin("Visitor Traders");
    const id = await invite(company, newPerson().email);
    const page = await new Browser().get(pageOf(id));
    expect(page.status).toBe(200);
    expect(page.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
    const html = await page.text();
    expect(html.split(`<form method="post" action="${PAGE}">`)).toHaveLength(3);
    expect(html).toContain('<input type="hidden" name="action" value="sign-in">');
    expect(html).toContain('<input type="hidden" name="action" value="sign-up">');
    expect(formField(html, "id")).toBe(id);
    expect(html).not.toContain(company.name);
  });

  it("shows the invited person the company, the role and the email, with an Accept button", async () => {
    const company = await companyWithAdmin("Viewing Traders");
    const person = newPerson("Sara Khan");
    const id = await invite(company, person.email, "admin");
    const browser = new Browser();
    await signUpOnPage(browser, id, person);

    const page = await browser.get(pageOf(id));
    expect(page.status).toBe(200);
    const html = await page.text();
    const text = textOf(html);
    expect(text).toContain("Viewing Traders");
    expect(text).toContain("as admin");
    expect(text).toContain(person.email);
    expect(html).toContain('name="action" value="accept"');
    expect(formField(html, "id")).toBe(id);
    // Looking changes nothing.
    expect(await statusOf(id)).toBe("pending");
    expect(await roleOf(person.email, company.orgId)).toBeNull();
  });
});

describe("accepting an invitation", () => {
  it("makes the person a member with the invited role, closes the invitation, and says to reconnect", async () => {
    const company = await companyWithAdmin("Accepting Traders");
    const person = newPerson("Bilal Ahmed");
    const id = await invite(company, person.email);
    const browser = new Browser();
    await signUpOnPage(browser, id, person);

    const accepted = await browser.post(PAGE, { action: "accept", id });
    expect(accepted.status).toBe(200);
    expect(textOf(await accepted.text())).toContain(
      "You are now a member of Accepting Traders as member. To use it in Claude or ChatGPT, disconnect the " +
        "Stockroom server, connect it again, and pick Accepting Traders.",
    );
    expect(await roleOf(person.email, company.orgId)).toBe("member");
    expect(await statusOf(id)).toBe("accepted");

    // The link works once: a second accept, or another look, gets the one message.
    await expectRefused(browser, id, company);
    expect(await roleOf(person.email, company.orgId)).toBe("member");
  });

  it("lets a person with an account sign in on the page, after refusing a wrong password", async () => {
    const company = await companyWithAdmin("Sign In Traders");
    const person = newPerson("Ayesha Malik");
    const id = await invite(company, person.email, "admin");
    // The account exists already, made in another browser.
    await signUpOnPage(new Browser(), id, person);

    const browser = new Browser();
    const wrong = await browser.post(PAGE, { action: "sign-in", id, email: person.email, password: "not-the-password" });
    expect(wrong.status).toBe(400);
    const again = await wrong.text();
    expect(textOf(again)).toContain(WRONG_CREDENTIALS);
    expect(formField(again, "id")).toBe(id);

    const signedIn = await browser.post(PAGE, {
      action: "sign-in",
      id,
      email: person.email.toUpperCase(),
      password: person.password,
    });
    expect(signedIn.status).toBe(302);
    expect(redirectTarget(signedIn).href).toBe(new URL(pageOf(id), ORIGIN).href);
    expect((await browser.post(PAGE, { action: "accept", id })).status).toBe(200);
    expect(await roleOf(person.email, company.orgId)).toBe("admin");
  });
});

describe("refusals: one 403 message that names no company", () => {
  it("refuses an account with another email, and adds no one", async () => {
    const company = await companyWithAdmin("Other Email Traders");
    const invited = newPerson("Invited Person");
    const other = newPerson("Someone Else");
    const id = await invite(company, invited.email);
    const browser = new Browser();
    await signUpOnPage(browser, id, other);

    await expectRefused(browser, id, company);
    expect(await roleOf(other.email, company.orgId)).toBeNull();
    expect(await statusOf(id)).toBe("pending");
  });

  it("refuses an invitation whose expiry has passed", async () => {
    const company = await companyWithAdmin("Expired Traders");
    const person = newPerson("Late Person");
    const id = await invite(company, person.email);
    await env.DB.prepare(`UPDATE invitation SET expiresAt = ?1 WHERE id = ?2`)
      .bind(new Date(Date.now() - 60_000).toISOString(), id)
      .run();
    const browser = new Browser();
    await signUpOnPage(browser, id, person);

    await expectRefused(browser, id, company);
    expect(await roleOf(person.email, company.orgId)).toBeNull();
  });

  it("refuses a canceled invitation, while the newer link for the same email works", async () => {
    const company = await companyWithAdmin("Canceled Traders");
    const person = newPerson("Twice Invited");
    const first = await invite(company, person.email);
    const second = await invite(company, person.email);
    expect(await statusOf(first)).toBe("canceled");
    const browser = new Browser();
    await signUpOnPage(browser, second, person);

    await expectRefused(browser, first, company);
    expect((await browser.post(PAGE, { action: "accept", id: second })).status).toBe(200);
    expect(await roleOf(person.email, company.orgId)).toBe("member");
    expect(await statusOf(first)).toBe("canceled");
  });

  it("refuses an invitation whose inviter is no longer an admin, checked when the link is used", async () => {
    // The invitation carries the inviter's authority, so it ends with it (AGENTS.md, authority at
    // run time). Found in the review before the deploy (T076).
    const company = await companyWithAdmin("Demoted Inviter Traders");
    const person = newPerson("Stranded Invitee");
    const id = await invite(company, person.email, "admin");
    await setRole(company.adminId, company.orgId, "member");
    const browser = new Browser();
    await signUpOnPage(browser, id, person);

    await expectRefused(browser, id, company);
    expect(await roleOf(person.email, company.orgId)).toBeNull();
    expect(await statusOf(id)).toBe("pending");
  });

  it("refuses an invitation ID that doesn't exist", async () => {
    const company = await companyWithAdmin("Unknown Link Traders");
    const person = newPerson("Curious Person");
    const id = await invite(company, person.email);
    const browser = new Browser();
    await signUpOnPage(browser, id, person);

    await expectRefused(browser, "x".repeat(32), company);
    expect(await statusOf(id)).toBe("pending");
  });

  it("lets a person signed in with the wrong account sign out there, then accept with the right one", async () => {
    const company = await companyWithAdmin("Switch Account Traders");
    const invited = newPerson("Right Person");
    const other = newPerson("Wrong Person");
    const id = await invite(company, invited.email);
    const browser = new Browser();
    await signUpOnPage(browser, id, other);

    const refused = await browser.get(pageOf(id));
    expect(refused.status).toBe(403);
    expect(await refused.text()).toContain('name="action" value="sign-out"');
    const signedOut = await browser.post(PAGE, { action: "sign-out", id });
    expect(signedOut.status).toBe(302);
    expect(redirectTarget(signedOut).href).toBe(new URL(pageOf(id), ORIGIN).href);
    const forms = await browser.get(pageOf(id));
    expect(forms.status).toBe(200);
    expect(await forms.text()).toContain('value="sign-up"');

    await signUpOnPage(browser, id, invited);
    expect((await browser.post(PAGE, { action: "accept", id })).status).toBe(200);
    expect(await roleOf(invited.email, company.orgId)).toBe("member");
    expect(await roleOf(other.email, company.orgId)).toBeNull();
  });
});

describe("other routes in", () => {
  it("refuses every form post from another site, or with no Origin, with 403, and does nothing", async () => {
    const company = await companyWithAdmin("Origin Traders");
    const person = newPerson("Origin Person");
    const id = await invite(company, person.email);
    const browser = new Browser();
    const forms: Record<string, string>[] = [
      { action: "sign-up", id, name: person.name, email: person.email, password: person.password },
      { action: "sign-in", id, email: person.email, password: person.password },
      { action: "accept", id },
      { action: "sign-out", id },
    ];
    for (const origin of ["https://evil.example", null]) {
      for (const form of forms) {
        const answer = await browser.post(PAGE, form, origin);
        expect(answer.status, `${form.action} from ${origin}`).toBe(403);
        expect(textOf(await answer.text())).toContain(WRONG_ORIGIN);
      }
    }
    const accounts = await env.DB.prepare(`SELECT count(*) AS n FROM "user" WHERE email = ?1`)
      .bind(person.email)
      .first<{ n: number }>();
    expect(accounts?.n).toBe(0);
    expect(await statusOf(id)).toBe("pending");
  });

  it("refuses a form whose id or action isn't one the page sends, with 400", async () => {
    const browser = new Browser();
    const forms: Record<string, string>[] = [
      { action: "accept" },
      { action: "accept", id: "a b" },
      { action: "delete", id: "abc123" },
      { id: "abc123" },
    ];
    for (const form of forms) {
      const answer = await browser.post(PAGE, form);
      expect(answer.status, JSON.stringify(form)).toBe(400);
      expect(textOf(await answer.text())).toContain(NOT_VALID);
    }
  });

  it("keeps Better Auth's own accept endpoint off over HTTP, even with the invited person's session", async () => {
    const company = await companyWithAdmin("Direct Traders");
    const person = newPerson("Direct Person");
    const id = await invite(company, person.email);
    const browser = new Browser();
    await signUpOnPage(browser, id, person);

    const direct = await browser.post("/api/auth/organization/accept-invitation", { invitationId: id });
    expect(direct.status).toBe(404);
    expect(await statusOf(id)).toBe("pending");
    expect(await roleOf(person.email, company.orgId)).toBeNull();
  });
});
