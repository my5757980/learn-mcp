import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { connectClient } from "./helpers/mcp-client";
import {
  Browser,
  ISSUER,
  ORIGIN,
  REDIRECT_URI,
  RESOURCE,
  type TestClient,
  connect,
  decodeClaims,
  formField,
  newPerson,
  redirectTarget,
  refresh,
  registerTestClient,
  startAuthorization,
} from "./helpers/oauth-flow";

// Sign-in, consent and the personal company, through the server's own pages
// (FR-004 to FR-007, FR-017, FR-018, FR-020, SC-004, SC-008;
// specs/step-04-auth/contracts/http-and-mcp.md, sections 1 and 5).

const WRONG_CREDENTIALS = "The email address or password is wrong.";
const TOO_MANY = "Too many attempts. Wait a minute and try again.";
const WRONG_ORIGIN = "This form must be sent from the Stockroom sign-in page.";
const CSP = "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'";

/** A person's companies and roles, read with SQL. */
async function companiesOf(userId: string) {
  const { results } = await env.DB.prepare(
    `SELECT o.id AS orgId, o.name AS name, o.slug AS slug, m.role AS role
     FROM member m JOIN organization o ON o.id = m.organizationId
     WHERE m.userId = ?1`,
  )
    .bind(userId)
    .all<{ orgId: string; name: string; slug: string; role: string }>();
  return results;
}

/** Starts a fresh authorization and opens the sign-in page it leads to. */
async function openSignIn(browser = new Browser(), client?: TestClient) {
  const authorization = await startAuthorization(browser, client ?? (await registerTestClient()));
  const page = await browser.get(redirectTarget(authorization.response));
  const html = await page.text();
  return { browser, authorization, page, html, oauthQuery: formField(html, "oauth_query") };
}

/** Signs a new person up from a fresh authorization, and stops at the consent page. */
async function signUpToConsent(client?: TestClient, person = newPerson()) {
  const { browser, authorization, oauthQuery } = await openSignIn(new Browser(), client);
  const answer = await browser.post("/sign-up", { ...person, oauth_query: oauthQuery });
  const consentUrl = redirectTarget(answer);
  expect(consentUrl.pathname).toBe("/consent");
  const page = await browser.get(consentUrl);
  return { browser, authorization, person, page, html: await page.text() };
}

describe("connecting through the sign-in pages", () => {
  it("connects a new person end to end, and the token lists the tools on /mcp", async () => {
    const connection = await connect({ person: newPerson(), mode: "sign-up" });
    const claims = decodeClaims(connection.accessToken);
    expect(claims.iss).toBe(ISSUER);
    expect([claims.aud].flat()).toContain(RESOURCE);
    expect(claims.sub).toBe(connection.userId);
    expect(claims.org_id).toBe(connection.orgId);
    expect(String(claims.scope).split(" ")).toContain("sales");

    const client = await connectClient("modern", { token: connection.accessToken });
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining(["list_company_members"]),
    );
    await client.close();
  });

  it("creates exactly one personal company at sign-up, with the person as admin, and none at sign-in", async () => {
    const person = newPerson("Bilal Khan");
    const first = await connect({ person, mode: "sign-up" });
    expect(await companiesOf(first.userId)).toEqual([
      { orgId: first.orgId, name: "Bilal Khan's company", slug: `personal-${first.userId}`, role: "admin" },
    ]);

    const second = await connect({ person, mode: "sign-in" });
    expect(second.userId).toBe(first.userId);
    expect(second.orgId).toBe(first.orgId);
    expect(await companiesOf(first.userId)).toHaveLength(1);
  });

  it("keeps the company in a refreshed token", async () => {
    const connection = await connect({ person: newPerson(), mode: "sign-up" });
    const refreshed = await refresh(connection);
    expect(decodeClaims(refreshed.access_token).org_id).toBe(connection.orgId);
  });

  it("repairs a missing personal company on the next connection", async () => {
    const person = newPerson("Repair Case");
    const first = await connect({ person, mode: "sign-up" });
    // As if the sign-up hook had failed after the account was created.
    await env.DB.batch([
      env.DB.prepare("DELETE FROM member WHERE organizationId = ?1").bind(first.orgId),
      env.DB.prepare("DELETE FROM organization WHERE id = ?1").bind(first.orgId),
    ]);

    const again = await connect({ person, mode: "sign-in" });
    const companies = await companiesOf(again.userId);
    expect(companies).toHaveLength(1);
    expect(companies[0]).toMatchObject({ orgId: again.orgId, slug: `personal-${again.userId}`, role: "admin" });
  });
});

describe("the sign-in page", () => {
  it("shows one message for a wrong password and for an unknown email address", async () => {
    const person = newPerson();
    await connect({ person, mode: "sign-up" });
    const unknown = `nobody.${crypto.randomUUID().slice(0, 8)}@stockroom.test`;
    for (const email of [person.email, unknown]) {
      const { browser, oauthQuery } = await openSignIn();
      const answer = await browser.post("/sign-in", { email, password: "wrong-password-1", oauth_query: oauthQuery });
      expect(answer.status).toBe(400);
      const html = await answer.text();
      expect(html).toContain(WRONG_CREDENTIALS);
      // The page comes back with the same signed query, so the person can try again.
      expect(formField(html, "oauth_query")).toBe(oauthQuery);
    }
  });

  it("refuses the eleventh sign-in attempt in a minute from one address with 429", async () => {
    const { browser, oauthQuery } = await openSignIn();
    const attempt = () =>
      browser.post("/sign-in", { email: "nobody@stockroom.test", password: "wrong-password-1", oauth_query: oauthQuery });
    for (let count = 1; count <= 10; count++) expect((await attempt()).status).toBe(400);
    const eleventh = await attempt();
    expect(eleventh.status).toBe(429);
    expect(await eleventh.text()).toContain(TOO_MANY);
  });
});

describe("the consent page", () => {
  it("shows the app's name, its web address and the company, all escaped", async () => {
    const client = await registerTestClient({ client_name: "<script>x</script>" });
    const { page, html } = await signUpToConsent(client, newPerson("Sara O'Neil"));
    expect(page.status).toBe(200);
    expect(html).toContain("&lt;script&gt;x&lt;/script&gt; wants to read your company's Stockroom sales data and record new orders.");
    expect(html).not.toContain("<script");
    expect(html).toContain("From: client.test");
    expect(html).toContain("Company: Sara O&#39;Neil&#39;s company");
  });

  // create_order records orders, so the page must not promise that the app changes nothing. Step
  // 05's wording, from when every tool only read, was still there in step 06's T077 live check. In
  // step 07 an admin can also change the company's settings and its members, so step 06's "It can't
  // change or delete what is already there." stopped being true too (found before the T084 check).
  it("says the app can record new orders, and that an admin can change settings and members, but no order", async () => {
    const { html } = await signUpToConsent();
    expect(html).toContain("the app can read this company's sales data and settings, and record new orders in it.");
    expect(html).toContain("If you are an admin, it can also change the company's settings, and invite, list and remove its members.");
    expect(html).toContain("It can't change or delete the orders already there.");
    expect(html).not.toContain("It can't change or delete what is already there.");
    expect(html).not.toContain("It can't change anything.");
  });

  // Better Auth remembers an Allow per app, person and company, and skips this page when the app
  // doesn't send prompt=consent, as ChatGPT doesn't (found in the T085 check). FR-005 asks for the
  // page before every token, so the server asks for consent on every connection.
  it("shows the consent page on every connection, even for an app and company already allowed", async () => {
    const client = await registerTestClient();
    const { browser, html } = await signUpToConsent(client);
    const allowed = await browser.post("/consent", {
      accept: "true",
      oauth_query: formField(html, "oauth_query"),
      organizationId: formField(html, "organizationId"),
    });
    expect(redirectTarget(allowed).searchParams.has("code")).toBe(true);

    // The same browser, still signed in, the same app and company, and no prompt=consent.
    const again = await startAuthorization(browser, client);
    expect(redirectTarget(again.response).pathname).toBe("/consent");
  });

  // prompt=none asks for no page, so it can't show the consent page FR-005 requires: an earlier
  // Allow must not bring a code without it (found in the T093 review).
  it("answers prompt=none with consent_required and no code, even after an Allow", async () => {
    const client = await registerTestClient();
    const { browser, html } = await signUpToConsent(client);
    const allowed = await browser.post("/consent", {
      accept: "true",
      oauth_query: formField(html, "oauth_query"),
      organizationId: formField(html, "organizationId"),
    });
    expect(redirectTarget(allowed).searchParams.has("code")).toBe(true);

    const silent = await startAuthorization(browser, client, { prompt: "none" });
    const back = redirectTarget(silent.response);
    expect(`${back.origin}${back.pathname}`).toBe(REDIRECT_URI);
    expect(back.searchParams.get("error")).toBe("consent_required");
    expect(back.searchParams.has("code")).toBe(false);
    expect(back.searchParams.get("state")).toBe(silent.state);
  });

  // The page looks the app's name up through Better Auth, and that lookup is rate limited. Without
  // the visitor's address, Better Auth counts every visitor in one shared "no-trusted-ip" bucket, so
  // a busy minute would turn the name into the bare host (found in the T058 live check).
  it("counts the app-name lookup against the visitor's own address, never one shared bucket", async () => {
    const { browser, page } = await signUpToConsent();
    expect(page.status).toBe(200);
    const { results } = await env.DB.prepare(`SELECT key FROM rateLimit WHERE key LIKE ?1`)
      .bind("%|/oauth2/public-client")
      .all<{ key: string }>();
    const keys = results.map((row) => row.key);
    expect(keys).toContain(`${browser.ip}|/oauth2/public-client`);
    expect(keys).not.toContain("no-trusted-ip|/oauth2/public-client");
  });

  it("returns to the app with error=access_denied and no code when the person denies", async () => {
    const { browser, authorization, html } = await signUpToConsent();
    const answer = await browser.post("/consent", { accept: "false", oauth_query: formField(html, "oauth_query") });
    const back = redirectTarget(answer);
    expect(`${back.origin}${back.pathname}`).toBe(REDIRECT_URI);
    expect(back.searchParams.get("error")).toBe("access_denied");
    expect(back.searchParams.get("state")).toBe(authorization.state);
    expect(back.searchParams.has("code")).toBe(false);
  });
});

describe("refusals", () => {
  it("never redirects to a return address that wasn't registered (0 of 3)", async () => {
    const client = await registerTestClient();
    const unregistered = [
      "https://evil.example/callback", // another host
      "https://client.test/other", // another path
      "https://client.test/callback?x=1", // an added query
    ];
    let redirectedThere = 0;
    for (const redirectUri of unregistered) {
      const { response } = await startAuthorization(new Browser(), client, { redirectUri });
      const target = redirectTarget(response);
      if (target.href.startsWith(redirectUri)) redirectedThere++;
      // The browser stays on this server: its error page, never sign-in.
      expect(`${target.origin}${target.pathname}`).toBe(`${ISSUER}/error`);
      expect(target.searchParams.get("error")).toBe("invalid_redirect");
    }
    expect(redirectedThere).toBe(0);
  });

  it.each(["/sign-in", "/sign-up", "/consent"])(
    "refuses a POST to %s from another site, or with no Origin, with 403",
    async (path) => {
      for (const origin of ["https://evil.example", null]) {
        const answer = await new Browser().post(path, { email: "a@stockroom.test", password: "x", oauth_query: "x" }, origin);
        expect(answer.status).toBe(403);
        expect(await answer.text()).toContain(WRONG_ORIGIN);
      }
    },
  );

  // Referrer-Policy is same-origin, never no-referrer: under no-referrer a real browser sends
  // `Origin: null` on the form post, and the Origin check refuses it. These tests set Origin
  // themselves, so only the header value guards against that (found in the T038 browser check).
  it("sends the security headers on every page, with no form-action", async () => {
    const { page: signIn } = await openSignIn();
    const { page: consent } = await signUpToConsent();
    const { browser, oauthQuery } = await openSignIn();
    const wrong = await browser.post("/sign-in", { email: "nobody@stockroom.test", password: "x", oauth_query: oauthQuery });
    const refused = await new Browser().post("/sign-in", {}, "https://evil.example");
    for (const page of [signIn, consent, wrong, refused]) {
      expect(page.headers.get("Content-Security-Policy")).toBe(CSP);
      expect(page.headers.get("X-Frame-Options")).toBe("DENY");
      expect(page.headers.get("Referrer-Policy")).toBe("same-origin");
      expect(page.headers.get("Cache-Control")).toBe("no-store");
      expect(page.headers.get("Content-Type")).toContain("text/html");
    }
  });
});

describe("a server without its secret", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ["missing", undefined],
    ["too short", "only-twenty-characters"],
  ])("refuses sign-in and /mcp when the secret is %s", async (_, secret) => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = { ...env, BETTER_AUTH_SECRET: secret } as unknown as Env;
    for (const path of ["/mcp", "/api/auth/ok", "/sign-in", "/.well-known/oauth-protected-resource/mcp"]) {
      const request = new Request<unknown, IncomingRequestCfProperties>(`${ORIGIN}${path}`);
      const response = await worker.fetch(request, broken, createExecutionContext());
      expect(response.status).toBe(500);
      expect(await response.text()).toBe("Server is not configured.");
    }
    // One line naming the problem, never the value.
    expect(logged).toHaveBeenCalledWith("BETTER_AUTH_SECRET is missing or too short");
  });
});
